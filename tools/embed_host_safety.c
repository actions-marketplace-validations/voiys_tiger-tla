#define _POSIX_C_SOURCE 200809L
#define _DEFAULT_SOURCE

#include "tiger_tla.h"

#include <fcntl.h>
#include <pthread.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

static volatile sig_atomic_t g_usr1_hits = 0;

static void usr1_handler(int signo) {
    (void)signo;
    g_usr1_hits += 1;
}

static void die(const char *msg) {
    fprintf(stderr, "embed_host_safety FAIL: %s\n", msg);
    exit(1);
}

static int contains_n(const uint8_t *buf, size_t len, const char *needle) {
    size_t nlen = strlen(needle);
    if (nlen == 0 || nlen > len) return 0;
    for (size_t i = 0; i + nlen <= len; i++) {
        if (memcmp(buf + i, needle, nlen) == 0) return 1;
    }
    return 0;
}

typedef struct {
    int id;
    int failed;
} WorkerArgs;

static void *worker_thread_fn(void *arg) {
    WorkerArgs *w = (WorkerArgs *)arg;
    const char *spec =
        "---- MODULE ThreadSpec ----\n"
        "EXTENDS Naturals\n"
        "VARIABLE x\n"
        "Init == x = 0\n"
        "Next == x < 4 /\\ x' = x + 1\n"
        "Safe == x <= 4\n"
        "====\n";
    const char *cfg = "INIT Init\nNEXT Next\nINVARIANT Safe\nCHECK_DEADLOCK FALSE\n";
    tiger_tla_workspace_v1 ws = {
        .struct_size = (uint32_t)sizeof(tiger_tla_workspace_v1),
        .root = {
            .name = { (const uint8_t *)"ThreadSpec", 10 },
            .source = { (const uint8_t *)spec, strlen(spec) },
        },
        .config = { (const uint8_t *)cfg, strlen(cfg) },
    };
    tiger_tla_model_v1 *model = NULL;
    if (tiger_tla_prepare_v1(&ws, &model, NULL) != TIGER_TLA_V1_OK || model == NULL) {
        w->failed = 1;
        return NULL;
    }
    const char *tr = "{\"x\":0}\n{\"x\":1}\n{\"x\":2}\n";
    tiger_tla_bytes_v1 ndjson = { (const uint8_t *)tr, strlen(tr) };
    for (int i = 0; i < 100; i++) {
        tiger_tla_result_v1 *res = NULL;
        if (tiger_tla_model_validate_trace_v1(model, NULL, NULL, ndjson, &res) != TIGER_TLA_V1_OK ||
            res == NULL) {
            w->failed = 2;
            break;
        }
        tiger_tla_bytes_v1 view = { 0, 0 };
        if (tiger_tla_result_json_v1(res, &view) != TIGER_TLA_V1_OK ||
            !contains_n(view.ptr, view.len, "\"status\":\"ok\"")) {
            w->failed = 3;
            tiger_tla_result_free_v1(res);
            break;
        }
        tiger_tla_result_free_v1(res);
    }
    tiger_tla_model_free_v1(model);
    return NULL;
}

typedef struct {
    tiger_tla_control_v1 *ctrl;
    int got_cancelled;
} CancelArgs;

static void *cancel_runner_fn(void *arg) {
    CancelArgs *ca = (CancelArgs *)arg;
    const char *spec =
        "---- MODULE HugeSpec ----\n"
        "EXTENDS Naturals\n"
        "VARIABLE x\n"
        "Init == x = 0\n"
        "Next == x < 1000000 /\\ x' = x + 1\n"
        "Safe == x <= 1000000\n"
        "====\n";
    const char *cfg = "INIT Init\nNEXT Next\nINVARIANT Safe\nCHECK_DEADLOCK FALSE\n";
    tiger_tla_workspace_v1 ws = {
        .struct_size = (uint32_t)sizeof(tiger_tla_workspace_v1),
        .root = {
            .name = { (const uint8_t *)"HugeSpec", 8 },
            .source = { (const uint8_t *)spec, strlen(spec) },
        },
        .config = { (const uint8_t *)cfg, strlen(cfg) },
    };
    tiger_tla_model_v1 *model = NULL;
    if (tiger_tla_prepare_v1(&ws, &model, NULL) != TIGER_TLA_V1_OK || model == NULL) {
        return NULL;
    }
    tiger_tla_result_v1 *res = NULL;
    if (tiger_tla_model_check_v1(model, NULL, ca->ctrl, &res) == TIGER_TLA_V1_OK && res != NULL) {
        tiger_tla_bytes_v1 view = { 0, 0 };
        if (tiger_tla_result_json_v1(res, &view) == TIGER_TLA_V1_OK &&
            contains_n(view.ptr, view.len, "\"status\":\"cancelled\"")) {
            ca->got_cancelled = 1;
        }
        tiger_tla_result_free_v1(res);
    }
    tiger_tla_model_free_v1(model);
    return NULL;
}

int main(void) {
    /* 1. Install host alternate signal stack and SIGUSR1 handler. */
    size_t alt_size = 65536;
    void *alt_mem = malloc(alt_size);
    if (!alt_mem) die("malloc sigaltstack");
    stack_t ss_in = { .ss_sp = alt_mem, .ss_size = alt_size, .ss_flags = 0 };
    if (sigaltstack(&ss_in, NULL) != 0) die("sigaltstack install");

    struct sigaction sa_in;
    memset(&sa_in, 0, sizeof(sa_in));
    sa_in.sa_handler = usr1_handler;
    sa_in.sa_flags = SA_ONSTACK;
    sigemptyset(&sa_in.sa_mask);
    if (sigaction(SIGUSR1, &sa_in, NULL) != 0) die("sigaction install");

    /* 2. Capture stdout/stderr around library calls to verify zero unexpected output. */
    fflush(stdout);
    fflush(stderr);
    int out_pipe[2], err_pipe[2];
    if (pipe(out_pipe) != 0 || pipe(err_pipe) != 0) die("pipe");
    int saved_out = dup(STDOUT_FILENO);
    int saved_err = dup(STDERR_FILENO);
    dup2(out_pipe[1], STDOUT_FILENO);
    dup2(err_pipe[1], STDERR_FILENO);
    close(out_pipe[1]);
    close(err_pipe[1]);

    /* 3. Run 4 concurrent host threads with independent models. */
    pthread_t threads[4];
    WorkerArgs args[4];
    for (int i = 0; i < 4; i++) {
        args[i].id = i;
        args[i].failed = 0;
        if (pthread_create(&threads[i], NULL, worker_thread_fn, &args[i]) != 0) {
            die("pthread_create worker");
        }
    }
    for (int i = 0; i < 4; i++) {
        pthread_join(threads[i], NULL);
    }

    /* 4. Cross-thread cooperative cancellation of a 1M-state search. */
    tiger_tla_control_v1 *ctrl = NULL;
    if (tiger_tla_control_create_v1(&ctrl) != TIGER_TLA_V1_OK || ctrl == NULL) {
        die("control_create_v1");
    }
    CancelArgs ca = { .ctrl = ctrl, .got_cancelled = 0 };
    pthread_t cancel_t;
    if (pthread_create(&cancel_t, NULL, cancel_runner_fn, &ca) != 0) die("pthread_create cancel");
    struct timespec ts = { .tv_sec = 0, .tv_nsec = 10 * 1000 * 1000 }; /* 10ms */
    nanosleep(&ts, NULL);
    tiger_tla_control_cancel_v1(ctrl);
    pthread_join(cancel_t, NULL);
    tiger_tla_control_free_v1(ctrl);

    /* Restore stdout/stderr and inspect captured pipes. */
    fflush(stdout);
    fflush(stderr);
    dup2(saved_out, STDOUT_FILENO);
    dup2(saved_err, STDERR_FILENO);
    close(saved_out);
    close(saved_err);

    char tmp[64];
    ssize_t leaked_out = read(out_pipe[0], tmp, sizeof(tmp));
    ssize_t leaked_err = read(err_pipe[0], tmp, sizeof(tmp));
    close(out_pipe[0]);
    close(err_pipe[0]);

    for (int i = 0; i < 4; i++) {
        if (args[i].failed != 0) die("worker thread failed");
    }
    if (!ca.got_cancelled) die("cross-thread cancel did not return cancelled");
    if (leaked_out != 0 || leaked_err != 0) die("unexpected stdout/stderr output from library");

    /* 5. Verify sigaltstack and SIGUSR1 handler are untouched and still fire. */
    stack_t ss_after;
    if (sigaltstack(NULL, &ss_after) != 0) die("sigaltstack query");
    if (ss_after.ss_sp != alt_mem || ss_after.ss_size != alt_size) {
        die("sigaltstack modified by library");
    }
    struct sigaction sa_after;
    if (sigaction(SIGUSR1, NULL, &sa_after) != 0) die("sigaction query");
    if (sa_after.sa_handler != usr1_handler || (sa_after.sa_flags & SA_ONSTACK) == 0) {
        die("sigaction modified by library");
    }
    raise(SIGUSR1);
    if (g_usr1_hits != 1) die("host SIGUSR1 handler did not fire");

    stack_t ss_disable = { .ss_flags = SS_DISABLE };
    sigaltstack(&ss_disable, NULL);
    free(alt_mem);
    printf("embed_host_safety PASS (4 threads, cross-thread cancel, sigaltstack & stdio clean)\n");
    return 0;
}

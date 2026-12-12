#include "tiger_tla.h"

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static void die(const char *msg) {
    fprintf(stderr, "embed_c_smoke FAIL: %s\n", msg);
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

int main(void) {
    if (tiger_tla_abi_version() != TIGER_TLA_ABI_VERSION_1) die("abi version");
    tiger_tla_result_free_v1(NULL);

    const char *base_src =
        "---- MODULE CBase ----\n"
        "EXTENDS Naturals\n"
        "Lim == 2\n"
        "====\n";
    const char *main_src =
        "---- MODULE CMain ----\n"
        "EXTENDS Naturals, CBase\n"
        "VARIABLE x\n"
        "Init == x = 0\n"
        "Next == x < 3 /\\ x' = x + 1\n"
        "Small == x < Lim\n"
        "====\n";
    const char *cfg_src = "INIT Init\nNEXT Next\nINVARIANT Small\n";

    tiger_tla_module_v1 extra = {
        .name = { (const uint8_t *)"CBase", 5 },
        .source = { (const uint8_t *)base_src, strlen(base_src) },
    };
    tiger_tla_workspace_v1 ws = {
        .struct_size = (uint32_t)sizeof(tiger_tla_workspace_v1),
        .reserved = 0,
        .root = {
            .name = { (const uint8_t *)"CMain", 5 },
            .source = { (const uint8_t *)main_src, strlen(main_src) },
        },
        .config = { (const uint8_t *)cfg_src, strlen(cfg_src) },
        .modules = &extra,
        .module_count = 1,
    };

    /* 1. Reject invalid struct_size and enforce max_bytes fail-closed as memory_limit. */
    tiger_tla_result_v1 *res = (tiger_tla_result_v1 *)0x1;
    tiger_tla_options_v1 bad_opt = { .struct_size = 4 };
    if (tiger_tla_check_v1(&ws, &bad_opt, &res) != TIGER_TLA_V1_INVALID) die("bad struct_size");
    if (res != NULL) die("out not cleared on invalid");

    tiger_tla_options_v1 mb_opt = {
        .struct_size = (uint32_t)sizeof(tiger_tla_options_v1),
        .max_bytes = 64,
    };
    if (tiger_tla_check_v1(&ws, &mb_opt, &res) != TIGER_TLA_V1_OK || res == NULL) {
        die("max_bytes check");
    }
    tiger_tla_bytes_v1 mb_view = { 0, 0 };
    if (tiger_tla_result_json_v1(res, &mb_view) != TIGER_TLA_V1_OK ||
        !contains_n(mb_view.ptr, mb_view.len, "\"status\":\"memory_limit\"")) {
        die("max_bytes memory_limit status");
    }
    tiger_tla_result_free_v1(res);
    res = NULL;

    /* 2. Multi-module check with full counterexample trace in JSON v1. */
    if (tiger_tla_check_v1(&ws, NULL, &res) != TIGER_TLA_V1_OK || res == NULL) {
        die("check_v1 invocation");
    }
    tiger_tla_bytes_v1 view = { 0, 0 };
    if (tiger_tla_result_json_v1(res, &view) != TIGER_TLA_V1_OK || view.ptr == NULL) {
        die("result_json_v1 check");
    }
    if (!contains_n(view.ptr, view.len, "\"schema_version\":1")) die("schema_version");
    if (!contains_n(view.ptr, view.len, "\"status\":\"invariant\"")) die("invariant status");
    if (!contains_n(view.ptr, view.len, "\"violated_name\":\"Small\"")) die("violated_name");
    if (!contains_n(view.ptr, view.len, "\"trace_text\":\"State 1:")) die("trace_text");
    tiger_tla_result_free_v1(res);

    /* 3. Multi-module trace validation with structured diffs in JSON v1. */
    const char *bad_trace = "{\"x\":0}\n{\"x\":9}\n";
    tiger_tla_bytes_v1 ndjson = { (const uint8_t *)bad_trace, strlen(bad_trace) };
    res = NULL;
    if (tiger_tla_validate_trace_v1(&ws, NULL, ndjson, &res) != TIGER_TLA_V1_OK || res == NULL) {
        die("validate_trace_v1 invocation");
    }
    if (tiger_tla_result_json_v1(res, &view) != TIGER_TLA_V1_OK || view.ptr == NULL) {
        die("result_json_v1 trace");
    }
    if (!contains_n(view.ptr, view.len, "\"status\":\"diverged\"")) die("diverged status");
    if (!contains_n(view.ptr, view.len, "\"diverged_line\":2")) die("diverged_line");
    if (!contains_n(view.ptr, view.len, "\"diffs\":[{")) die("diffs");
    tiger_tla_result_free_v1(res);

    /* 4. Prepared model reuse (500 traces) + rejection diagnostics + control cancel/reset. */
    tiger_tla_model_free_v1(NULL);
    tiger_tla_control_free_v1(NULL);

    const char *bad_src = "not valid tla";
    tiger_tla_workspace_v1 bad_ws = {
        .struct_size = (uint32_t)sizeof(tiger_tla_workspace_v1),
        .root = {
            .name = { (const uint8_t *)"Bad", 3 },
            .source = { (const uint8_t *)bad_src, strlen(bad_src) },
        },
        .config = { (const uint8_t *)cfg_src, strlen(cfg_src) },
    };
    tiger_tla_model_v1 *bad_model = (tiger_tla_model_v1 *)0x1;
    tiger_tla_result_v1 *bad_diag = NULL;
    if (tiger_tla_prepare_v1(&bad_ws, &bad_model, &bad_diag) != TIGER_TLA_V1_REJECTED) {
        die("prepare_v1 rejected rc");
    }
    if (bad_model != NULL || bad_diag == NULL) die("prepare_v1 rejected outputs");
    if (tiger_tla_result_json_v1(bad_diag, &view) != TIGER_TLA_V1_OK ||
        !contains_n(view.ptr, view.len, "\"kind\":\"prepare\"")) {
        die("prepare_v1 diagnostic json");
    }
    tiger_tla_result_free_v1(bad_diag);

    tiger_tla_model_v1 *model = NULL;
    tiger_tla_result_v1 *prep_diag = (tiger_tla_result_v1 *)0x1;
    if (tiger_tla_prepare_v1(&ws, &model, &prep_diag) != TIGER_TLA_V1_OK ||
        model == NULL || prep_diag != NULL) {
        die("prepare_v1 ok");
    }

    tiger_tla_control_v1 *ctrl = NULL;
    if (tiger_tla_control_create_v1(&ctrl) != TIGER_TLA_V1_OK || ctrl == NULL) {
        die("control_create_v1");
    }
    tiger_tla_control_cancel_v1(ctrl);
    res = NULL;
    if (tiger_tla_model_check_v1(model, NULL, ctrl, &res) != TIGER_TLA_V1_OK || res == NULL) {
        die("model_check_v1 cancelled");
    }
    if (tiger_tla_result_json_v1(res, &view) != TIGER_TLA_V1_OK ||
        !contains_n(view.ptr, view.len, "\"status\":\"cancelled\"")) {
        die("cancelled status");
    }
    tiger_tla_result_free_v1(res);

    tiger_tla_control_reset_v1(ctrl);
    const char *ok_trace = "{\"x\":0}\n{\"x\":1}\n";
    tiger_tla_bytes_v1 ok_ndjson = { (const uint8_t *)ok_trace, strlen(ok_trace) };
    for (int i = 0; i < 500; i++) {
        tiger_tla_bytes_v1 cur = (i % 10 == 9) ? ndjson : ok_ndjson;
        res = NULL;
        if (tiger_tla_model_validate_trace_v1(model, NULL, ctrl, cur, &res) != TIGER_TLA_V1_OK ||
            res == NULL) {
            die("model_validate_trace_v1 loop");
        }
        if (tiger_tla_result_json_v1(res, &view) != TIGER_TLA_V1_OK) die("loop json");
        const char *want = (i % 10 == 9) ? "\"status\":\"diverged\"" : "\"status\":\"ok\"";
        if (!contains_n(view.ptr, view.len, want)) die("loop status mismatch");
        tiger_tla_result_free_v1(res);
    }

    /* 4b. Online TraceSession: lease BUSY, step push, finish, reset, divergence diffs, free. */
    tiger_tla_session_free_v1(NULL);
    tiger_tla_session_v1 *sess = NULL;
    if (tiger_tla_session_create_v1(model, NULL, ctrl, &sess) != TIGER_TLA_V1_OK || sess == NULL) {
        die("session_create_v1");
    }
    res = NULL;
    if (tiger_tla_model_check_v1(model, NULL, ctrl, &res) != TIGER_TLA_V1_BUSY || res != NULL) {
        die("model busy while session active");
    }
    const char *obs0 = "{\"x\":0}";
    const char *obs1 = "{\"x\":1}";
    const char *obs_bad = "{\"x\":99}";
    tiger_tla_bytes_v1 b0 = { (const uint8_t *)obs0, strlen(obs0) };
    tiger_tla_bytes_v1 b1 = { (const uint8_t *)obs1, strlen(obs1) };
    tiger_tla_bytes_v1 bbad = { (const uint8_t *)obs_bad, strlen(obs_bad) };
    if (tiger_tla_session_push_v1(sess, b0, &res) != TIGER_TLA_V1_OK || res == NULL) die("push 1");
    if (tiger_tla_result_json_v1(res, &view) != TIGER_TLA_V1_OK ||
        !contains_n(view.ptr, view.len, "\"kind\":\"step\"") ||
        !contains_n(view.ptr, view.len, "\"status\":\"ok\"")) {
        die("push 1 json");
    }
    tiger_tla_result_free_v1(res);
    if (tiger_tla_session_push_v1(sess, b1, &res) != TIGER_TLA_V1_OK || res == NULL) die("push 2");
    tiger_tla_result_free_v1(res);
    if (tiger_tla_session_finish_v1(sess, &res) != TIGER_TLA_V1_OK || res == NULL) die("finish");
    if (tiger_tla_result_json_v1(res, &view) != TIGER_TLA_V1_OK ||
        !contains_n(view.ptr, view.len, "\"states_matched\":2")) {
        die("finish json");
    }
    tiger_tla_result_free_v1(res);

    if (tiger_tla_session_reset_v1(sess) != TIGER_TLA_V1_OK) die("session_reset_v1");
    if (tiger_tla_session_push_v1(sess, b0, &res) != TIGER_TLA_V1_OK) die("reset push 1");
    tiger_tla_result_free_v1(res);
    if (tiger_tla_session_push_v1(sess, bbad, &res) != TIGER_TLA_V1_OK) die("reset push bad");
    if (tiger_tla_result_json_v1(res, &view) != TIGER_TLA_V1_OK ||
        !contains_n(view.ptr, view.len, "\"status\":\"diverged\"") ||
        !contains_n(view.ptr, view.len, "\"diffs\":[{")) {
        die("session divergence json");
    }
    tiger_tla_result_free_v1(res);
    tiger_tla_session_free_v1(sess);

    tiger_tla_control_free_v1(ctrl);
    tiger_tla_model_free_v1(model);

    /* 5. Legacy v0 compatibility shim remains intact. */
    const char *v0_src =
        "---- MODULE V0 ----\n"
        "VARIABLE x\n"
        "Init == x = 0\n"
        "Next == x' = x\n"
        "====\n";
    const char *v0_cfg = "INIT Init\nNEXT Next\n";
    tiger_tla_c_result_t v0_res;
    if (tiger_tla_check_buffers(v0_src, strlen(v0_src), v0_cfg, strlen(v0_cfg), 1, 1, &v0_res) != 0) {
        die("v0 check_buffers");
    }
    if (v0_res.exit_code != 0 || v0_res.distinct != 1) die("v0 result counts");

    printf("embed_c_smoke PASS\n");
    return 0;
}

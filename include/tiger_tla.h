#ifndef TIGER_TLA_H
#define TIGER_TLA_H

#include <stddef.h>
#include <stdint.h>

#if defined(_WIN32) || defined(__CYGWIN__)
#  if defined(TIGER_TLA_SHARED_BUILD)
#    define TIGER_TLA_API __declspec(dllexport)
#  elif defined(TIGER_TLA_SHARED)
#    define TIGER_TLA_API __declspec(dllimport)
#  else
#    define TIGER_TLA_API
#  endif
#elif defined(__GNUC__) || defined(__clang__)
#  define TIGER_TLA_API __attribute__((visibility("default")))
#else
#  define TIGER_TLA_API
#endif

#ifdef __cplusplus
extern "C" {
#endif

/* ====================================================================
 * Versioned C ABI v1 (recommended)
 *
 * Ownership & safety contract:
 *   - Input slices are borrowed for the duration of the call only.
 *   - On invocation failure (return code < 0), `*out` is set to NULL.
 *   - On invocation success (TIGER_TLA_V1_OK), `*out` receives an owned
 *     opaque result handle (including parse/config errors and violations).
 *   - `tiger_tla_result_json_v1` returns a borrowed UTF-8 JSON view valid
 *     until `tiger_tla_result_free_v1(result)` is called.
 *   - Free results only via `tiger_tla_result_free_v1` (`NULL` is a no-op).
 *   - Suitable for trusted in-process workloads; use subprocess `ttla` or
 *     an isolated WASM worker for untrusted specs.
 * ==================================================================== */

#define TIGER_TLA_ABI_VERSION_1 1u

#define TIGER_TLA_V1_REJECTED     1
#define TIGER_TLA_V1_OK           0
#define TIGER_TLA_V1_INVALID     -1
#define TIGER_TLA_V1_OOM         -2
#define TIGER_TLA_V1_UNSUPPORTED -3
#define TIGER_TLA_V1_BUSY        -4

#define TIGER_TLA_V1_NO_DEADLOCK         0x01u
#define TIGER_TLA_V1_REQUIRE_ALL_ACTIONS 0x02u
#define TIGER_TLA_V1_REQUIRE_ALL_FIELDS  0x04u
#define TIGER_TLA_V1_SKIP_INVARIANTS     0x08u
#define TIGER_TLA_V1_SKIP_CONSTRAINTS    0x10u

typedef struct tiger_tla_result_v1 tiger_tla_result_v1;
typedef struct tiger_tla_model_v1 tiger_tla_model_v1;
typedef struct tiger_tla_control_v1 tiger_tla_control_v1;
typedef struct tiger_tla_session_v1 tiger_tla_session_v1;

typedef struct {
    const uint8_t *ptr;
    size_t len;
} tiger_tla_bytes_v1;

typedef struct {
    tiger_tla_bytes_v1 name;
    tiger_tla_bytes_v1 source;
} tiger_tla_module_v1;

typedef struct {
    uint32_t struct_size;
    uint32_t flags;
    uint64_t max_states;
    uint64_t max_bytes;
    uint32_t max_hidden_steps;
    uint32_t reserved;
} tiger_tla_options_v1;

typedef struct {
    uint32_t struct_size;
    uint32_t reserved;
    tiger_tla_module_v1 root;
    tiger_tla_bytes_v1 config;
    const tiger_tla_module_v1 *modules;
    size_t module_count;
} tiger_tla_workspace_v1;

TIGER_TLA_API uint32_t tiger_tla_abi_version(void);

TIGER_TLA_API int32_t tiger_tla_check_v1(
    const tiger_tla_workspace_v1 *workspace,
    const tiger_tla_options_v1 *options,
    tiger_tla_result_v1 **out
);

TIGER_TLA_API int32_t tiger_tla_validate_trace_v1(
    const tiger_tla_workspace_v1 *workspace,
    const tiger_tla_options_v1 *options,
    tiger_tla_bytes_v1 ndjson,
    tiger_tla_result_v1 **out
);

TIGER_TLA_API int32_t tiger_tla_result_json_v1(
    const tiger_tla_result_v1 *result,
    tiger_tla_bytes_v1 *out
);

TIGER_TLA_API void tiger_tla_result_free_v1(tiger_tla_result_v1 *result);

/* Prepared reusable model handles (one active call per model; independent models may run
 * concurrently across host threads).
 * Returns:
 *   TIGER_TLA_V1_OK (0):       *out_model != NULL, *out_diag = NULL (if out_diag != NULL).
 *   TIGER_TLA_V1_REJECTED (1): *out_model = NULL,  *out_diag != NULL (if out_diag != NULL).
 *   < 0:                       *out_model = NULL,  *out_diag = NULL. */
TIGER_TLA_API int32_t tiger_tla_prepare_v1(
    const tiger_tla_workspace_v1 *workspace,
    tiger_tla_model_v1 **out_model,
    tiger_tla_result_v1 **out_diag
);

TIGER_TLA_API int32_t tiger_tla_model_check_v1(
    tiger_tla_model_v1 *model,
    const tiger_tla_options_v1 *options,
    const tiger_tla_control_v1 *control,
    tiger_tla_result_v1 **out
);

TIGER_TLA_API int32_t tiger_tla_model_validate_trace_v1(
    tiger_tla_model_v1 *model,
    const tiger_tla_options_v1 *options,
    const tiger_tla_control_v1 *control,
    tiger_tla_bytes_v1 ndjson,
    tiger_tla_result_v1 **out
);

TIGER_TLA_API void tiger_tla_model_free_v1(tiger_tla_model_v1 *model);

/* Cooperative cancellation control handles (`cancel` is safe from another host thread). */
TIGER_TLA_API int32_t tiger_tla_control_create_v1(tiger_tla_control_v1 **out_control);
TIGER_TLA_API void    tiger_tla_control_cancel_v1(tiger_tla_control_v1 *control);
TIGER_TLA_API void    tiger_tla_control_reset_v1(tiger_tla_control_v1 *control);
TIGER_TLA_API void    tiger_tla_control_free_v1(tiger_tla_control_v1 *control);

/* Incremental online trace-validation sessions.
 * A live session holds an exclusive lease on its parent `model` until `tiger_tla_session_free_v1`
 * (concurrent calls on `model` return `TIGER_TLA_V1_BUSY`).
 *   - `push` validates one JSON observation object and returns JSON v1 (`kind: "step"`).
 *   - `finish` evaluates coverage gates and returns JSON v1 (`kind: "trace"`).
 *   - `reset` clears session state while retaining buffer capacity for the next execution. */
TIGER_TLA_API int32_t tiger_tla_session_create_v1(
    tiger_tla_model_v1 *model,
    const tiger_tla_options_v1 *options,
    const tiger_tla_control_v1 *control,
    tiger_tla_session_v1 **out_session
);

TIGER_TLA_API int32_t tiger_tla_session_push_v1(
    tiger_tla_session_v1 *session,
    tiger_tla_bytes_v1 obs_json,
    tiger_tla_result_v1 **out_result
);

TIGER_TLA_API int32_t tiger_tla_session_finish_v1(
    tiger_tla_session_v1 *session,
    tiger_tla_result_v1 **out_result
);

TIGER_TLA_API int32_t tiger_tla_session_reset_v1(tiger_tla_session_v1 *session);

TIGER_TLA_API void tiger_tla_session_free_v1(tiger_tla_session_v1 *session);

/* ====================================================================
 * Legacy v0 batch ABI (preserved byte-for-byte for compatibility)
 * ==================================================================== */

typedef enum tiger_tla_mode {
    TIGER_TLA_MODE_AUTO = 0,
    TIGER_TLA_MODE_FORCE_GENERAL = 1,
    TIGER_TLA_MODE_FORCE_BITPACK = 2,
    TIGER_TLA_MODE_COMPARE_TIERS = 3,
} tiger_tla_mode_t;

typedef struct tiger_tla_c_result {
    uint8_t status;
    uint8_t exit_code;
    uint8_t used_bitpack;
    uint8_t tier_mismatch;
    uint32_t depth;
    uint64_t generated;
    uint64_t distinct;
    uint64_t init_generated;
    uint64_t init_distinct;
    char violated_name[128];
    char error_message[256];
} tiger_tla_c_result_t;

TIGER_TLA_API int tiger_tla_check_buffers(
    const char *tla_ptr,
    size_t tla_len,
    const char *cfg_ptr,
    size_t cfg_len,
    uint32_t mode_flags,
    uint32_t workers,
    tiger_tla_c_result_t *out_result
);

#define TIGER_TLA_TRACE_REQUIRE_ALL_ACTIONS 0x01u
#define TIGER_TLA_TRACE_REQUIRE_ALL_FIELDS  0x02u
#define TIGER_TLA_TRACE_SKIP_INVARIANTS     0x04u
#define TIGER_TLA_TRACE_SKIP_CONSTRAINTS    0x08u

typedef struct tiger_tla_trace_result {
    uint8_t status;
    uint8_t exit_code;
    uint8_t reserved[2];
    uint32_t lines_processed;
    uint32_t states_matched;
    uint32_t hidden_steps_used;
    uint32_t stutter_count;
    uint32_t diverged_line;
    char violated_invariant[128];
    char message[256];
} tiger_tla_trace_result_t;

TIGER_TLA_API int tiger_tla_validate_trace(
    const char *tla_ptr,
    size_t tla_len,
    const char *cfg_ptr,
    size_t cfg_len,
    const char *ndjson_ptr,
    size_t ndjson_len,
    uint32_t max_hidden_steps,
    uint32_t flags,
    tiger_tla_trace_result_t *out_result
);

#ifdef __cplusplus
}
#endif

#endif

#include "tiger_tla.h"

#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <memory>
#include <string_view>

namespace {

struct ResultDeleter {
    void operator()(tiger_tla_result_v1 *p) const noexcept { tiger_tla_result_free_v1(p); }
};
struct ModelDeleter {
    void operator()(tiger_tla_model_v1 *p) const noexcept { tiger_tla_model_free_v1(p); }
};
struct ControlDeleter {
    void operator()(tiger_tla_control_v1 *p) const noexcept { tiger_tla_control_free_v1(p); }
};
struct SessionDeleter {
    void operator()(tiger_tla_session_v1 *p) const noexcept { tiger_tla_session_free_v1(p); }
};

using ResultPtr = std::unique_ptr<tiger_tla_result_v1, ResultDeleter>;
using ModelPtr = std::unique_ptr<tiger_tla_model_v1, ModelDeleter>;
using ControlPtr = std::unique_ptr<tiger_tla_control_v1, ControlDeleter>;
using SessionPtr = std::unique_ptr<tiger_tla_session_v1, SessionDeleter>;

tiger_tla_bytes_v1 as_bytes(std::string_view sv) noexcept {
    return tiger_tla_bytes_v1{
        reinterpret_cast<const uint8_t *>(sv.data()),
        sv.size(),
    };
}

void die(const char *msg) {
    std::fprintf(stderr, "embed_cpp_smoke FAIL: %s\n", msg);
    std::exit(1);
}

}  // namespace

int main() {
    if (tiger_tla_abi_version() != TIGER_TLA_ABI_VERSION_1) die("abi version");

    constexpr std::string_view kBase =
        "---- MODULE CppBase ----\nEXTENDS Naturals\nLim == 2\n====\n";
    constexpr std::string_view kMain =
        "---- MODULE CppMain ----\nEXTENDS Naturals, CppBase\nVARIABLE x\n"
        "Init == x = 0\nNext == x < Lim /\\ x' = x + 1\nSafe == x <= Lim\n====\n";
    constexpr std::string_view kCfg = "INIT Init\nNEXT Next\nINVARIANT Safe\nCHECK_DEADLOCK FALSE\n";

    tiger_tla_module_v1 mod{as_bytes("CppBase"), as_bytes(kBase)};
    tiger_tla_workspace_v1 ws{};
    ws.struct_size = static_cast<uint32_t>(sizeof(tiger_tla_workspace_v1));
    ws.root = tiger_tla_module_v1{as_bytes("CppMain"), as_bytes(kMain)};
    ws.config = as_bytes(kCfg);
    ws.modules = &mod;
    ws.module_count = 1;

    tiger_tla_model_v1 *raw_model = nullptr;
    tiger_tla_result_v1 *raw_diag = nullptr;
    if (tiger_tla_prepare_v1(&ws, &raw_model, &raw_diag) != TIGER_TLA_V1_OK || !raw_model) {
        die("prepare_v1");
    }
    ModelPtr model(raw_model);

    tiger_tla_control_v1 *raw_ctrl = nullptr;
    if (tiger_tla_control_create_v1(&raw_ctrl) != TIGER_TLA_V1_OK || !raw_ctrl) {
        die("control_create_v1");
    }
    ControlPtr ctrl(raw_ctrl);

    tiger_tla_result_v1 *raw_res = nullptr;
    if (tiger_tla_model_check_v1(model.get(), nullptr, ctrl.get(), &raw_res) != TIGER_TLA_V1_OK) {
        die("model_check_v1");
    }
    ResultPtr chk_res(raw_res);
    tiger_tla_bytes_v1 view{};
    if (tiger_tla_result_json_v1(chk_res.get(), &view) != TIGER_TLA_V1_OK) die("check json");
    std::string_view chk_sv(reinterpret_cast<const char *>(view.ptr), view.len);
    if (chk_sv.find("\"status\":\"ok\"") == std::string_view::npos ||
        chk_sv.find("\"distinct\":3") == std::string_view::npos) {
        die("check json content");
    }

    constexpr std::string_view kTrace = "{\"x\":0}\n{\"x\":1}\n{\"x\":2}\n";
    raw_res = nullptr;
    if (tiger_tla_model_validate_trace_v1(
            model.get(), nullptr, ctrl.get(), as_bytes(kTrace), &raw_res) != TIGER_TLA_V1_OK) {
        die("model_validate_trace_v1");
    }
    ResultPtr tr_res(raw_res);
    if (tiger_tla_result_json_v1(tr_res.get(), &view) != TIGER_TLA_V1_OK) die("trace json");
    std::string_view tr_sv(reinterpret_cast<const char *>(view.ptr), view.len);
    if (tr_sv.find("\"status\":\"ok\"") == std::string_view::npos ||
        tr_sv.find("\"states_matched\":3") == std::string_view::npos) {
        die("trace json content");
    }

    tiger_tla_session_v1 *raw_sess = nullptr;
    if (tiger_tla_session_create_v1(model.get(), nullptr, ctrl.get(), &raw_sess) !=
            TIGER_TLA_V1_OK ||
        !raw_sess) {
        die("session_create_v1");
    }
    {
        SessionPtr sess(raw_sess);
        for (std::string_view obs : {"{\"x\":0}", "{\"x\":1}", "{\"x\":2}"}) {
            raw_res = nullptr;
            if (tiger_tla_session_push_v1(sess.get(), as_bytes(obs), &raw_res) != TIGER_TLA_V1_OK) {
                die("session_push_v1");
            }
            ResultPtr step_res(raw_res);
            if (tiger_tla_result_json_v1(step_res.get(), &view) != TIGER_TLA_V1_OK) {
                die("step json");
            }
            std::string_view sv(reinterpret_cast<const char *>(view.ptr), view.len);
            if (sv.find("\"status\":\"ok\"") == std::string_view::npos) die("step status");
        }
        raw_res = nullptr;
        if (tiger_tla_session_finish_v1(sess.get(), &raw_res) != TIGER_TLA_V1_OK) {
            die("session_finish_v1");
        }
        ResultPtr fin_res(raw_res);
        if (tiger_tla_result_json_v1(fin_res.get(), &view) != TIGER_TLA_V1_OK) die("fin json");
        std::string_view fsv(reinterpret_cast<const char *>(view.ptr), view.len);
        if (fsv.find("\"states_matched\":3") == std::string_view::npos) die("fin content");
    }

    std::printf("embed_cpp_smoke PASS\n");
    return 0;
}

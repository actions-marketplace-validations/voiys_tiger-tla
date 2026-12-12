#include "tiger_tla.hpp"

#include <cstdio>
#include <cstdlib>
#include <string_view>

namespace {

void die(const char *msg) {
    std::fprintf(stderr, "embed_cpp_smoke FAIL: %s\n", msg);
    std::exit(1);
}

}  // namespace

int main() {
    if (tiger_tla::abi_version() != TIGER_TLA_ABI_VERSION_1) die("abi version");

    constexpr std::string_view kBase =
        "---- MODULE CppBase ----\nEXTENDS Naturals\nLim == 2\n====\n";
    constexpr std::string_view kMain =
        "---- MODULE CppMain ----\nEXTENDS Naturals, CppBase\nVARIABLE x\n"
        "Init == x = 0\nNext == x < Lim /\\ x' = x + 1\nSafe == x <= Lim\n====\n";
    constexpr std::string_view kCfg = "INIT Init\nNEXT Next\nINVARIANT Safe\nCHECK_DEADLOCK FALSE\n";

    tiger_tla::Workspace ws{{"CppMain", kMain}, kCfg, {{"CppBase", kBase}}};

    // Rejected workspace surfaces diagnostic JSON cleanly.
    tiger_tla::Workspace bad_ws{{"Bad", "invalid"}, kCfg, {}};
    tiger_tla::Model bad_model;
    tiger_tla::Result bad_diag;
    if (tiger_tla::Model::prepare(bad_ws, bad_model, &bad_diag) != TIGER_TLA_V1_REJECTED ||
        bad_model || bad_diag.json().find("\"kind\":\"prepare\"") == std::string_view::npos) {
        die("prepare rejected");
    }

    tiger_tla::Model model;
    tiger_tla::Result diag;
    if (tiger_tla::Model::prepare(ws, model, &diag) != TIGER_TLA_V1_OK || !model || diag) {
        die("prepare ok");
    }

    tiger_tla::Control ctrl;
    if (tiger_tla::Control::create(ctrl) != TIGER_TLA_V1_OK || !ctrl) die("control create");

    // Enforced max_bytes returns memory_limit and leaves model reusable.
    tiger_tla::Options tight{};
    tight.max_bytes = 64;
    tiger_tla::Result mem_res;
    if (model.check(mem_res, &tight, &ctrl) != TIGER_TLA_V1_OK ||
        mem_res.json().find("\"status\":\"memory_limit\"") == std::string_view::npos) {
        die("max_bytes memory_limit");
    }

    tiger_tla::Result chk_res;
    if (model.check(chk_res, nullptr, &ctrl) != TIGER_TLA_V1_OK ||
        chk_res.json().find("\"status\":\"ok\"") == std::string_view::npos ||
        chk_res.json().find("\"distinct\":3") == std::string_view::npos) {
        die("model check");
    }

    tiger_tla::Result tr_res;
    if (model.validate_trace("{\"x\":0}\n{\"x\":1}\n{\"x\":2}\n", tr_res, nullptr, &ctrl) !=
            TIGER_TLA_V1_OK ||
        tr_res.json().find("\"states_matched\":3") == std::string_view::npos) {
        die("model validate_trace");
    }

    {
        tiger_tla::TraceSession sess;
        if (model.start_trace_session(sess, nullptr, &ctrl) != TIGER_TLA_V1_OK || !sess) {
            die("start_trace_session");
        }
        tiger_tla::Result busy_res;
        if (model.check(busy_res, nullptr, &ctrl) != TIGER_TLA_V1_BUSY || busy_res) {
            die("expected BUSY lease");
        }
        for (std::string_view obs : {"{\"x\":0}", "{\"x\":1}", "{\"x\":2}"}) {
            tiger_tla::Result step_res;
            if (sess.push(obs, step_res) != TIGER_TLA_V1_OK ||
                step_res.json().find("\"status\":\"ok\"") == std::string_view::npos) {
                die("session push");
            }
        }
        tiger_tla::Result fin_res;
        if (sess.finish(fin_res) != TIGER_TLA_V1_OK ||
            fin_res.json().find("\"states_matched\":3") == std::string_view::npos) {
            die("session finish");
        }
        if (sess.reset() != TIGER_TLA_V1_OK) die("session reset");
        tiger_tla::Result d0, dbad;
        if (sess.push("{\"x\":0}", d0) != TIGER_TLA_V1_OK) die("reset push 0");
        if (sess.push("{\"x\":99}", dbad) != TIGER_TLA_V1_OK ||
            dbad.json().find("\"status\":\"diverged\"") == std::string_view::npos ||
            dbad.json().find("\"diffs\":[{") == std::string_view::npos) {
            die("session divergence");
        }
    }

    // Lease released after sess goes out of scope.
    tiger_tla::Result after_res;
    if (model.check(after_res, nullptr, &ctrl) != TIGER_TLA_V1_OK ||
        after_res.json().find("\"status\":\"ok\"") == std::string_view::npos) {
        die("post-session check");
    }

    std::printf("embed_cpp_smoke PASS\n");
    return 0;
}

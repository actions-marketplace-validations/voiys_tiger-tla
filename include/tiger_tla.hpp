#ifndef TIGER_TLA_HPP
#define TIGER_TLA_HPP

#include "tiger_tla.h"

#include <cstdint>
#include <string_view>
#include <utility>
#include <vector>

namespace tiger_tla {

inline uint32_t abi_version() noexcept { return ::tiger_tla_abi_version(); }

inline tiger_tla_bytes_v1 to_bytes(std::string_view sv) noexcept {
    return tiger_tla_bytes_v1{
        sv.empty() ? nullptr : reinterpret_cast<const uint8_t *>(sv.data()),
        sv.size(),
    };
}

struct Module {
    std::string_view name;
    std::string_view source;
};

struct Workspace {
    Module root;
    std::string_view config{};
    std::vector<Module> modules{};
};

struct Options {
    uint32_t flags = 0;
    uint64_t max_states = 0;
    uint64_t max_bytes = 0;
    uint32_t max_hidden_steps = 0;

    tiger_tla_options_v1 to_c() const noexcept {
        tiger_tla_options_v1 out{};
        out.struct_size = static_cast<uint32_t>(sizeof(tiger_tla_options_v1));
        out.flags = flags;
        out.max_states = max_states;
        out.max_bytes = max_bytes;
        out.max_hidden_steps = max_hidden_steps;
        out.reserved = 0;
        return out;
    }
};

namespace detail {

struct RawWorkspace {
    std::vector<tiger_tla_module_v1> extra;
    tiger_tla_workspace_v1 ws{};

    explicit RawWorkspace(const Workspace &in) {
        extra.reserve(in.modules.size());
        for (const auto &m : in.modules) {
            extra.push_back(tiger_tla_module_v1{to_bytes(m.name), to_bytes(m.source)});
        }
        ws.struct_size = static_cast<uint32_t>(sizeof(tiger_tla_workspace_v1));
        ws.reserved = 0;
        ws.root = tiger_tla_module_v1{to_bytes(in.root.name), to_bytes(in.root.source)};
        ws.config = to_bytes(in.config);
        ws.modules = extra.empty() ? nullptr : extra.data();
        ws.module_count = extra.size();
    }
};

}  // namespace detail

class Result {
public:
    Result() noexcept = default;
    explicit Result(tiger_tla_result_v1 *ptr) noexcept : ptr_(ptr) {}
    ~Result() noexcept { reset(); }

    Result(const Result &) = delete;
    Result &operator=(const Result &) = delete;

    Result(Result &&other) noexcept : ptr_(std::exchange(other.ptr_, nullptr)) {}
    Result &operator=(Result &&other) noexcept {
        if (this != &other) {
            reset();
            ptr_ = std::exchange(other.ptr_, nullptr);
        }
        return *this;
    }

    void reset(tiger_tla_result_v1 *ptr = nullptr) noexcept {
        if (ptr_ != nullptr) ::tiger_tla_result_free_v1(ptr_);
        ptr_ = ptr;
    }

    explicit operator bool() const noexcept { return ptr_ != nullptr; }
    tiger_tla_result_v1 *raw() const noexcept { return ptr_; }

    std::string_view json() const noexcept {
        if (ptr_ == nullptr) return {};
        tiger_tla_bytes_v1 view{};
        if (::tiger_tla_result_json_v1(ptr_, &view) != TIGER_TLA_V1_OK || view.ptr == nullptr) {
            return {};
        }
        return std::string_view(reinterpret_cast<const char *>(view.ptr), view.len);
    }

private:
    tiger_tla_result_v1 *ptr_ = nullptr;
};

class Control {
public:
    Control() noexcept = default;
    explicit Control(tiger_tla_control_v1 *ptr) noexcept : ptr_(ptr) {}
    ~Control() noexcept { close(); }

    Control(const Control &) = delete;
    Control &operator=(const Control &) = delete;

    Control(Control &&other) noexcept : ptr_(std::exchange(other.ptr_, nullptr)) {}
    Control &operator=(Control &&other) noexcept {
        if (this != &other) {
            close();
            ptr_ = std::exchange(other.ptr_, nullptr);
        }
        return *this;
    }

    static int32_t create(Control &out) noexcept {
        out.close();
        tiger_tla_control_v1 *raw = nullptr;
        int32_t rc = ::tiger_tla_control_create_v1(&raw);
        if (rc == TIGER_TLA_V1_OK) out.ptr_ = raw;
        return rc;
    }

    void cancel() const noexcept { ::tiger_tla_control_cancel_v1(ptr_); }
    void reset() const noexcept { ::tiger_tla_control_reset_v1(ptr_); }

    void close() noexcept {
        if (ptr_ != nullptr) {
            ::tiger_tla_control_free_v1(ptr_);
            ptr_ = nullptr;
        }
    }

    explicit operator bool() const noexcept { return ptr_ != nullptr; }
    tiger_tla_control_v1 *raw() const noexcept { return ptr_; }

private:
    tiger_tla_control_v1 *ptr_ = nullptr;
};

class TraceSession {
public:
    TraceSession() noexcept = default;
    explicit TraceSession(tiger_tla_session_v1 *ptr) noexcept : ptr_(ptr) {}
    ~TraceSession() noexcept { close(); }

    TraceSession(const TraceSession &) = delete;
    TraceSession &operator=(const TraceSession &) = delete;

    TraceSession(TraceSession &&other) noexcept : ptr_(std::exchange(other.ptr_, nullptr)) {}
    TraceSession &operator=(TraceSession &&other) noexcept {
        if (this != &other) {
            close();
            ptr_ = std::exchange(other.ptr_, nullptr);
        }
        return *this;
    }

    int32_t push(std::string_view obs_json, Result &out) noexcept {
        out.reset();
        tiger_tla_result_v1 *raw = nullptr;
        int32_t rc = ::tiger_tla_session_push_v1(ptr_, to_bytes(obs_json), &raw);
        if (rc == TIGER_TLA_V1_OK) out.reset(raw);
        return rc;
    }

    int32_t finish(Result &out) noexcept {
        out.reset();
        tiger_tla_result_v1 *raw = nullptr;
        int32_t rc = ::tiger_tla_session_finish_v1(ptr_, &raw);
        if (rc == TIGER_TLA_V1_OK) out.reset(raw);
        return rc;
    }

    int32_t reset() noexcept { return ::tiger_tla_session_reset_v1(ptr_); }

    void close() noexcept {
        if (ptr_ != nullptr) {
            ::tiger_tla_session_free_v1(ptr_);
            ptr_ = nullptr;
        }
    }

    explicit operator bool() const noexcept { return ptr_ != nullptr; }
    tiger_tla_session_v1 *raw() const noexcept { return ptr_; }

private:
    tiger_tla_session_v1 *ptr_ = nullptr;
};

class Model {
public:
    Model() noexcept = default;
    explicit Model(tiger_tla_model_v1 *ptr) noexcept : ptr_(ptr) {}
    ~Model() noexcept { close(); }

    Model(const Model &) = delete;
    Model &operator=(const Model &) = delete;

    Model(Model &&other) noexcept : ptr_(std::exchange(other.ptr_, nullptr)) {}
    Model &operator=(Model &&other) noexcept {
        if (this != &other) {
            close();
            ptr_ = std::exchange(other.ptr_, nullptr);
        }
        return *this;
    }

    static int32_t prepare(const Workspace &ws, Model &out, Result *out_diag = nullptr) {
        out.close();
        if (out_diag != nullptr) out_diag->reset();
        detail::RawWorkspace raw_ws(ws);
        tiger_tla_model_v1 *raw_model = nullptr;
        tiger_tla_result_v1 *raw_diag = nullptr;
        int32_t rc = ::tiger_tla_prepare_v1(
            &raw_ws.ws, &raw_model, out_diag != nullptr ? &raw_diag : nullptr);
        if (rc == TIGER_TLA_V1_OK) {
            out.ptr_ = raw_model;
        } else if (rc == TIGER_TLA_V1_REJECTED && out_diag != nullptr) {
            out_diag->reset(raw_diag);
        }
        return rc;
    }

    int32_t check(
        Result &out,
        const Options *options = nullptr,
        const Control *control = nullptr) noexcept {
        out.reset();
        tiger_tla_options_v1 c_opt = options != nullptr ? options->to_c() : Options{}.to_c();
        tiger_tla_result_v1 *raw = nullptr;
        int32_t rc = ::tiger_tla_model_check_v1(
            ptr_, options != nullptr ? &c_opt : nullptr,
            control != nullptr ? control->raw() : nullptr, &raw);
        if (rc == TIGER_TLA_V1_OK) out.reset(raw);
        return rc;
    }

    int32_t validate_trace(
        std::string_view ndjson,
        Result &out,
        const Options *options = nullptr,
        const Control *control = nullptr) noexcept {
        out.reset();
        tiger_tla_options_v1 c_opt = options != nullptr ? options->to_c() : Options{}.to_c();
        tiger_tla_result_v1 *raw = nullptr;
        int32_t rc = ::tiger_tla_model_validate_trace_v1(
            ptr_, options != nullptr ? &c_opt : nullptr,
            control != nullptr ? control->raw() : nullptr, to_bytes(ndjson), &raw);
        if (rc == TIGER_TLA_V1_OK) out.reset(raw);
        return rc;
    }

    int32_t start_trace_session(
        TraceSession &out,
        const Options *options = nullptr,
        const Control *control = nullptr) noexcept {
        out.close();
        tiger_tla_options_v1 c_opt = options != nullptr ? options->to_c() : Options{}.to_c();
        tiger_tla_session_v1 *raw = nullptr;
        int32_t rc = ::tiger_tla_session_create_v1(
            ptr_, options != nullptr ? &c_opt : nullptr,
            control != nullptr ? control->raw() : nullptr, &raw);
        if (rc == TIGER_TLA_V1_OK) out = TraceSession(raw);
        return rc;
    }

    void close() noexcept {
        if (ptr_ != nullptr) {
            ::tiger_tla_model_free_v1(ptr_);
            ptr_ = nullptr;
        }
    }

    explicit operator bool() const noexcept { return ptr_ != nullptr; }
    tiger_tla_model_v1 *raw() const noexcept { return ptr_; }

private:
    tiger_tla_model_v1 *ptr_ = nullptr;
};

inline int32_t check(const Workspace &ws, Result &out, const Options *options = nullptr) {
    out.reset();
    detail::RawWorkspace raw_ws(ws);
    tiger_tla_options_v1 c_opt = options != nullptr ? options->to_c() : Options{}.to_c();
    tiger_tla_result_v1 *raw = nullptr;
    int32_t rc = ::tiger_tla_check_v1(&raw_ws.ws, options != nullptr ? &c_opt : nullptr, &raw);
    if (rc == TIGER_TLA_V1_OK) out.reset(raw);
    return rc;
}

inline int32_t validate_trace(
    const Workspace &ws,
    std::string_view ndjson,
    Result &out,
    const Options *options = nullptr) {
    out.reset();
    detail::RawWorkspace raw_ws(ws);
    tiger_tla_options_v1 c_opt = options != nullptr ? options->to_c() : Options{}.to_c();
    tiger_tla_result_v1 *raw = nullptr;
    int32_t rc = ::tiger_tla_validate_trace_v1(
        &raw_ws.ws, options != nullptr ? &c_opt : nullptr, to_bytes(ndjson), &raw);
    if (rc == TIGER_TLA_V1_OK) out.reset(raw);
    return rc;
}

}  // namespace tiger_tla

#endif

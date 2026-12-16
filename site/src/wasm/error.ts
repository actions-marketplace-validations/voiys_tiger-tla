/**
 * Why the checker failed, as a typed error: its own module, so the root's `WasmClient` facade (entry.ts) can
 * fail with it before the checker's code (client.ts, live.ts) has loaded.
 */
import * as Data from "effect/Data";

/** boot: worker/wasm failed to load · crashed: worker died · disposed: client torn down · protocol: bad message · stopped: a check was interrupted, so the worker was stopped (WasmClient.ts) */
export type WasmFailureReason = "boot" | "crashed" | "disposed" | "protocol" | "stopped";

/** What a reader sees for each reason: no file, function or worker name. The detail for a developer rides in the error's `cause`. */
export const WASM_FAILURE_MESSAGE: Readonly<Record<WasmFailureReason, string>> = {
  boot: "The checker could not start",
  crashed: "The checker stopped working",
  disposed: "The checker was closed before it finished",
  protocol: "The checker's answer could not be read",
  stopped: "The checker was stopped",
};

/** `message` is the reader's sentence; `cause` is the detail for the console and the logs. */
export class WasmClientError extends Data.TaggedError("WasmClientError")<{
  readonly reason: WasmFailureReason;
  readonly message: string;
  readonly cause?: unknown;
}> {
  /** The error for `reason`, with the reader's sentence for it and `cause` (an Error or a message) as the detail. */
  static because(reason: WasmFailureReason, cause?: unknown): WasmClientError {
    return new WasmClientError({ reason, message: WASM_FAILURE_MESSAGE[reason], cause: typeof cause === "string" ? new Error(cause) : cause });
  }
}

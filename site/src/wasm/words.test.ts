/** The checker's words (words.ts): every status by name, one period per sentence, the checker's message quoted once. */
import { describe, expect, test } from "bun:test";

import { WasmCheckStatus } from "./schema.ts";
import { EMPTY_SPEC_WORDS, checkerFailureWords, checkerWords, isEmptySpec } from "./words.ts";

describe("checkerWords", () => {
  test("every status has a tag and a sentence that ends in exactly one period", () => {
    for (const status of WasmCheckStatus.literals) {
      for (const message of [undefined, "Unexpected token at line 3, column 16.", "  two\n lines..  "]) {
        for (const trace of [undefined, { steps: 1 }, { steps: 5 }]) {
          const words = checkerWords({ status, message, violated_name: "Consistent" }, trace);
          expect(words.tag.length, status).toBeGreaterThan(0);
          expect(words.sentence, status).toMatch(/[^.]\.$/);
          expect(words.sentence, status).not.toContain("..");
          expect(words.sentence, status).not.toMatch(/\s{2}|\n/);
        }
      }
    }
  });

  test("a problem is said in the reader's terms (what, and which line); the checker's own words are the console's", () => {
    expect(checkerWords({ status: "parse_error", message: "Could not parse the TLA+ module: MismatchedDelimiter at line 39, column 12." })).toEqual({
      tag: "Cannot read",
      tone: "problem",
      sentence: "Line 39 of the spec has a bracket that does not match. Fix it and check again.",
      detail: "Could not parse the TLA+ module: MismatchedDelimiter at line 39, column 12",
    });
    expect(checkerWords({ status: "parse_error", message: "Could not parse the TLA+ module: UnexpectedToken at line 4, column 11." }).sentence).toBe(
      "Line 4 of the spec has a word or symbol the checker did not expect there. Fix it and check again.",
    );
    expect(checkerWords({ status: "parse_error", message: "Could not parse the TLA+ module: UnterminatedModule at line 39, column 1." }).sentence).toBe(
      "The spec does not end: its last line, ====, is missing. Add it and check again.",
    );
    expect(checkerWords({ status: "parse_error", message: "Unknown operator Nope." }).sentence).toBe("The spec uses Nope, but never defines it. Define it or fix the name, then check again.");
    expect(checkerWords({ status: "config_error", message: "The invariant Missing specified in the configuration file\nis not defined in the specification." }).sentence).toBe(
      "The config checks Missing, but the spec does not define it. Fix the name in the config or define it in the spec.",
    );
    expect(checkerWords({ status: "config_error", message: "TLC found an error in the configuration file at line 3, col 1: ExpectedConfigSection." }).sentence).toBe(
      "Line 3 of the config is not something the checker understands. Fix it and check again.",
    );
    expect(checkerWords({ status: "runtime_error", message: "TLA+ buffer pointer is null" }).sentence).not.toContain("pointer");
    // No checker jargon reaches the reader, whatever the message.
    for (const status of ["parse_error", "config_error", "runtime_error"] as const) {
      const words = checkerWords({ status, message: "MismatchedDelimiter UnexpectedToken ExpectedConfigSection buffer pointer is null at line 7" });
      expect(words.sentence).not.toMatch(/Mismatched|UnexpectedToken|ExpectedConfig|pointer|null/);
      expect(words.detail).toContain("MismatchedDelimiter");
    }
  });

  test("the checker itself failing finishes the client's own clause once", () => {
    expect(checkerFailureWords({ reason: "boot", message: "The checker could not start" })).toEqual({ tag: "Not loaded", tone: "problem", sentence: "The checker could not start. Reload the page and check again." });
    expect(checkerFailureWords({ reason: "crashed", message: "The checker stopped working." }).sentence).toBe("The checker stopped working. Reload the page and check again.");
  });

  test("a violation names the rule and the trace's length", () => {
    expect(checkerWords({ status: "invariant", violated_name: "Consistent" }, { steps: 5 }).sentence).toBe("Consistent is broken after 5 steps.");
    expect(checkerWords({ status: "deadlock" }, { steps: 1 }).sentence).toBe("After 1 step nothing more can happen: the system is stuck.");
    expect(checkerWords({ status: "ok", distinct: 2 }).sentence).toBe("No rule was broken in any of the 2 states the checker found.");
  });

  test("an empty spec is refused before it is sent", () => {
    expect(isEmptySpec("")).toBe(true);
    expect(isEmptySpec(" \n\t ")).toBe(true);
    expect(isEmptySpec("---- MODULE M ----")).toBe(false);
    expect(EMPTY_SPEC_WORDS.sentence).toBe("The spec is empty.");
  });
});

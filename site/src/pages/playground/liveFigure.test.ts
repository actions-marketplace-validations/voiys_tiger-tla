/**
 * Every status the checker can answer (src/wasm/schema.ts `WasmCheckStatus`), by name, plus one it has
 * never sent: none throws, and only a broken rule with a path feeds the example's figure. (QA P0: a parse
 * error on /playground threw "unexpected checker status" from the figure and blanked the page.)
 */
import { describe, expect, test } from "bun:test";

import { TRACES } from "../../figures/oversell/trace.gen.ts";
import type { CheckResult } from "../../figures/runtime/trace.ts";
import { WasmCheckStatus } from "../../wasm/schema.ts";
import { FIGURE_STATUSES, figureOf } from "./liveFigure.ts";
import { resultCopy, resultStateOf, type ResultInput } from "./states.ts";

/** The oversell bug's path in the checker's own TLC text, as `trace_text` carries it. */
const OVERSELL_TRACE = TRACES.buggy.states
  .map((state) =>
    [
      `State ${state.step + 1}: <${state.action === null ? "Initial predicate" : `${state.action} line 1, col 1 to line 2, col 2 of module Oversell`}>`,
      ...Object.entries(state.vars).map(([name, value]) => `/\\ ${name} = ${value}`),
    ].join("\n"),
  )
  .join("\n\n");

const run = (status: string, trace_text: string | null): CheckResult => ({
  status,
  violated_name: status === "ok" ? null : "NoOversell",
  trace_text,
  generated: 31,
  distinct: 12,
  depth: 5,
});

const OVERSELL = { id: "oversell", kind: "buggy" } as const;
const STATUSES: ReadonlyArray<string> = WasmCheckStatus.literals;

describe("the figure a check feeds, for every checker status", () => {
  test("the statuses are the checker's eleven", () => {
    expect([...STATUSES].sort()).toEqual(
      ["action_property", "assertion", "assumption", "config_error", "deadlock", "invariant", "ok", "parse_error", "property", "runtime_error", "tautology"],
    );
  });

  for (const status of [...STATUSES, "a_status_never_sent"]) {
    test(`${status}: never throws; the figure only for a broken rule with a path`, () => {
      const withTrace = figureOf(OVERSELL, run(status, OVERSELL_TRACE));
      const withoutTrace = figureOf(OVERSELL, run(status, null));
      expect(withoutTrace).toBeNull();
      if (FIGURE_STATUSES.has(status)) expect(withTrace).toMatchObject({ status: "shown", id: "oversell" });
      else expect(withTrace).toBeNull();
    });
  }

  test("a trace the figure cannot read is the figure's own line, not a throw", () => {
    expect(figureOf(OVERSELL, run("invariant", "State 1: <Initial predicate>\nnot a TLC line"))).toEqual({ status: "unparsed", id: "oversell" });
  });

  test("no example figure, or one that is not a figure: nothing to feed", () => {
    expect(figureOf(null, run("invariant", OVERSELL_TRACE))).toBeNull();
    expect(figureOf({ id: "nope", kind: "buggy" }, run("invariant", OVERSELL_TRACE))).toBeNull();
  });
});

describe("the result pane, for every checker status", () => {
  const input = (status: string): ResultInput => ({
    wasm: "ready",
    wasmError: "",
    assets: "ready",
    assetsError: "",
    checkPhase: "done",
    checkFailure: "",
    checkModule: "Oversell",
    result: {
      status,
      exitCode: 12,
      distinct: 12,
      generated: 31,
      depth: 5,
      elapsedMs: 3,
      violatedName: "NoOversell",
      message: "a message from the checker",
      errorFile: null,
      errorLine: null,
      errorCol: null,
      traceSteps: 4,
      traceKind: null,
      stateCount: 12,
      symbolicActive: false,
      symbolicProved: false,
      symbolicK: null,
      symmetryActive: false,
      symmetryFallback: null,
      pluscal: false,
      trace: null,
      traceStates: 5,
    } as unknown as ResultInput["result"],
  });

  for (const status of [...STATUSES, "a_status_never_sent"]) {
    test(`${status}: a state with its own words`, () => {
      const state = resultStateOf(input(status));
      const copy = resultCopy(state);
      expect(copy.tag.length).toBeGreaterThan(0);
      if (status === "a_status_never_sent") expect(state).toEqual({ kind: "runtimeError", message: "the checker answered with status a_status_never_sent" });
    });
  }

  test("a parse error and a config error are their own states", () => {
    expect(resultStateOf(input("parse_error")).kind).toBe("parseError");
    expect(resultStateOf(input("config_error")).kind).toBe("configError");
  });
});

/**
 * Spec -> Runtime bridge: converts `ttla` ADR-015 ITF counterexamples (`CheckResult.trace_itf`
 * or `ttla --dump-itf`) into deterministic XState v6 replay plans, `@statelyai/test/paths`
 * `TestFixture` (`formatVersion: 2`) objects for `replayTest()`, and `SimulatedClock` replays.
 */

/**
 * Decodes an ADR-015 ITF JSON value (`#bigint`, `#set`, `#tup`, `#map`, `#unserializable`)
 * into a plain JavaScript value using an explicit work stack (zero recursion).
 */
export function decodeItfValue(root) {
  const holder = { value: undefined };
  const stack = [{ raw: root, assign: (v) => { holder.value = v; } }];

  while (stack.length > 0) {
    const { raw, assign } = stack.pop();
    if (raw === null || typeof raw !== "object") {
      assign(raw);
      continue;
    }
    if (Array.isArray(raw)) {
      const out = new Array(raw.length);
      assign(out);
      for (let i = raw.length - 1; i >= 0; i -= 1) {
        stack.push({ raw: raw[i], assign: (v) => { out[i] = v; } });
      }
      continue;
    }
    const keys = Object.keys(raw);
    if (keys.length === 1) {
      const k = keys[0];
      if (k === "#bigint") {
        const s = String(raw["#bigint"]);
        const n = Number(s);
        assign(Number.isSafeInteger(n) ? n : BigInt(s));
        continue;
      }
      if ((k === "#set" || k === "#tup") && Array.isArray(raw[k])) {
        const arr = raw[k];
        const out = new Array(arr.length);
        assign(out);
        for (let i = arr.length - 1; i >= 0; i -= 1) {
          stack.push({ raw: arr[i], assign: (v) => { out[i] = v; } });
        }
        continue;
      }
      if (k === "#map" && Array.isArray(raw["#map"])) {
        const pairs = raw["#map"];
        const entries = new Array(pairs.length);
        for (let i = 0; i < pairs.length; i += 1) entries[i] = [undefined, undefined];
        const finalize = () => {
          const allStrKeys = entries.every(([ek]) => typeof ek === "string");
          if (allStrKeys) {
            const obj = {};
            for (const [ek, ev] of entries) obj[ek] = ev;
            assign(obj);
          } else {
            assign(new Map(entries));
          }
        };
        stack.push({ raw: null, assign: finalize });
        for (let i = pairs.length - 1; i >= 0; i -= 1) {
          const pair = pairs[i];
          stack.push({ raw: pair[1], assign: (v) => { entries[i][1] = v; } });
          stack.push({ raw: pair[0], assign: (v) => { entries[i][0] = v; } });
        }
        continue;
      }
      if (k === "#unserializable") {
        assign(String(raw["#unserializable"]));
        continue;
      }
    }
    const obj = {};
    assign(obj);
    for (let i = keys.length - 1; i >= 0; i -= 1) {
      const key = keys[i];
      stack.push({ raw: raw[key], assign: (v) => { obj[key] = v; } });
    }
  }
  return holder.value;
}

function resolveItfTrace(checkOrItf) {
  if (!checkOrItf || typeof checkOrItf !== "object") {
    throw new Error("traceToXStatePlan: expected a CheckResult or ItfTrace object");
  }
  if (checkOrItf.kind === "check") {
    if (!checkOrItf.trace_itf) {
      throw new Error(
        `traceToXStatePlan: CheckResult has no trace_itf (status='${checkOrItf.status}')`,
      );
    }
    return checkOrItf.trace_itf;
  }
  if (Array.isArray(checkOrItf.states)) {
    return checkOrItf;
  }
  throw new Error("traceToXStatePlan: input is neither a CheckResult with trace_itf nor an ItfTrace");
}

function extractStepVars(stateObj) {
  const rawVars = {};
  const vars = {};
  for (const [k, v] of Object.entries(stateObj)) {
    if (k === "#meta") continue;
    rawVars[k] = v;
    vars[k] = decodeItfValue(v);
  }
  return { rawVars, vars };
}

function normalizeActionResults(mapped) {
  if (mapped == null) return [];
  return Array.isArray(mapped) ? mapped : [mapped];
}

function buildTimelineCommands(steps, initialInput, opts) {
  const timeline = [];
  let hasClockAdvance = false;
  for (const step of steps) {
    if (typeof step.advanceMs === "number" && step.advanceMs > 0) {
      hasClockAdvance = true;
      timeline.push({
        kind: "command",
        command: {
          type: "advance",
          milliseconds: step.advanceMs,
          deliveredEvents: [],
        },
      });
    }
    if (step.event) {
      timeline.push({
        kind: "event",
        command: {
          type: "event",
          event: step.event,
          phase: "generated",
          origin: "generator",
        },
      });
    }
  }
  const mode = opts.mode ?? (hasClockAdvance ? "executed" : "pure");
  const fixture = {
    formatVersion: 2,
    ...(opts.machineId || opts.machineVersion
      ? {
          machine: {
            ...(opts.machineId ? { id: opts.machineId } : {}),
            ...(opts.machineVersion ? { version: opts.machineVersion } : {}),
          },
        }
      : {}),
    start: { type: "input", input: initialInput },
    mode,
    timeline,
    ...(opts.expectFailure && timeline.length > 0 ? { failedAt: timeline.length - 1 } : {}),
  };
  return fixture;
}

/**
 * Translates a `ttla` counterexample (`CheckResult` or ADR-015 `ItfTrace`) into an
 * `XStateReplayPlan` carrying:
 * - decoded step-by-step TLA+ states and XState events / `SimulatedClock` advances
 * - a `@statelyai/test` `TestFixture` (`formatVersion: 2`) ready for `replayTest()`
 * - `toVitestCode()` to generate a copy-pasteable deterministic regression test
 */
export function traceToXStatePlan(checkOrItf, options = {}) {
  const itf = resolveItfTrace(checkOrItf);
  const {
    actionToEvent = (step) => (step.action ? { event: { type: step.action } } : null),
    initialInput: initialInputOpt = undefined,
    machineId = undefined,
    machineVersion = undefined,
    mode = undefined,
    expectFailure = false,
  } = options;

  const states = itf.states ?? [];
  if (states.length === 0) {
    throw new Error("traceToXStatePlan: ITF trace contains zero states");
  }

  const initExtracted = extractStepVars(states[0]);
  const initStep = {
    index: 0,
    action: states[0]["#meta"]?.action ?? null,
    vars: initExtracted.vars,
    rawVars: initExtracted.rawVars,
  };
  const initialInput =
    typeof initialInputOpt === "function" ? initialInputOpt(initStep) : initialInputOpt;

  const planSteps = [];
  let prevStep = initStep;

  for (let i = 1; i < states.length; i += 1) {
    const { rawVars, vars } = extractStepVars(states[i]);
    const currentStep = {
      index: i,
      action: states[i]["#meta"]?.action ?? null,
      vars,
      rawVars,
    };
    const mappedList = normalizeActionResults(actionToEvent(currentStep, prevStep));
    for (const item of mappedList) {
      if (!item || typeof item !== "object") continue;
      planSteps.push({
        traceIndex: i,
        action: currentStep.action,
        tlaVars: vars,
        ...(typeof item.advanceMs === "number" ? { advanceMs: item.advanceMs } : {}),
        ...(item.event ? { event: item.event } : {}),
      });
    }
    prevStep = currentStep;
  }

  const fixture = buildTimelineCommands(planSteps, initialInput, {
    machineId,
    machineVersion,
    mode,
    expectFailure,
  });

  const violated = itf["#meta"]?.violated ?? null;
  const status = itf["#meta"]?.status ?? null;
  const loopTo = typeof itf.loop === "number" ? itf.loop : null;

  return {
    status,
    violated,
    loopTo,
    vars: Array.isArray(itf.vars) ? [...itf.vars] : [],
    initStep,
    initialInput,
    steps: planSteps,
    fixture,
    toVitestCode(codeOpts = {}) {
      const importFrom = codeOpts.machineImport ?? "./machine";
      const machineName = codeOpts.machineExport ?? "machine";
      const testName =
        codeOpts.testName ??
        `reproduces ttla counterexample${violated ? ` (${violated})` : ""}`;
      const lines = [
        `import { describe, it } from "vitest";`,
        `import { replayTest } from "@statelyai/test/paths";`,
        `import { ${machineName} } from ${JSON.stringify(importFrom)};`,
        ``,
        `const fixture = ${JSON.stringify(fixture, null, 2)};`,
        ``,
        `describe("ttla counterexample replay", () => {`,
        `  it(${JSON.stringify(testName)}, async () => {`,
        `    await replayTest(${machineName}, fixture, { expect: ${JSON.stringify(expectFailure ? "failure" : "pass")} });`,
        `  });`,
        `});`,
        ``,
      ];
      return lines.join("\n");
    },
  };
}

/**
 * Replays an `XStateReplayPlan` directly against an XState v6 machine using `SimulatedClock`.
 * Pass `{ createActor, SimulatedClock }` to avoid dynamic import, or let it import `"xstate"`.
 */
export async function replayWithClock(machine, plan, options = {}) {
  const {
    createActor: createActorOpt = null,
    SimulatedClock: SimulatedClockOpt = null,
    inspect = undefined,
    assertState = null,
    lassoCycles = 0,
  } = options;

  let createActor = createActorOpt;
  let SimulatedClock = SimulatedClockOpt;
  if (!createActor || !SimulatedClock) {
    const xstate = await import("xstate");
    createActor = createActor ?? xstate.createActor;
    SimulatedClock = SimulatedClock ?? xstate.SimulatedClock;
  }

  const clock = new SimulatedClock();
  const actorOpts = {
    clock,
    ...(plan.initialInput !== undefined ? { input: plan.initialInput } : {}),
    ...(inspect ? { inspect } : {}),
  };
  const actor = createActor(machine, actorOpts);
  const snapshots = [];

  try {
    actor.start();
    const initSnap = actor.getSnapshot();
    snapshots.push(initSnap);
    if (typeof assertState === "function") {
      assertState(initSnap, plan.initStep, 0);
    }

    const executeStep = (step, seqIdx) => {
      if (typeof step.advanceMs === "number" && step.advanceMs > 0) {
        clock.increment(step.advanceMs);
      }
      if (step.event) {
        actor.send(step.event);
      }
      const snap = actor.getSnapshot();
      snapshots.push(snap);
      if (typeof assertState === "function") {
        assertState(snap, step, seqIdx);
      }
    };

    for (let i = 0; i < plan.steps.length; i += 1) {
      executeStep(plan.steps[i], i + 1);
    }

    if (lassoCycles > 0 && plan.loopTo !== null) {
      const cycleSteps = plan.steps.filter((s) => s.traceIndex > plan.loopTo);
      for (let c = 0; c < lassoCycles; c += 1) {
        for (let i = 0; i < cycleSteps.length; i += 1) {
          executeStep(cycleSteps[i], snapshots.length);
        }
      }
    }

    return {
      snapshots,
      finalSnapshot: snapshots[snapshots.length - 1],
      clockNow: clock.now(),
    };
  } finally {
    actor.stop();
  }
}

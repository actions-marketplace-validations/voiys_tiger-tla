/**
 * FIXTURE (copy-paste skeleton, never registered): a counter that two pushes take past its limit.
 * The figure is a pure function of checker state: `read` parses the printed vars, `poseOf` places parts,
 * `infoOf` writes the readout and one spoken sentence. Red only where `isViolation(ctx)`.
 */
import { asInt, parseVars } from "../../tla.ts";
import { isViolation, modelFromTrace } from "../../trace.ts";
import type { CardMeta, FigureDef, FigureModels } from "../../types.ts";
import { TRACES } from "./trace.gen.ts";

interface View {
  readonly count: number;
}

/** World units the token travels per push (shared with build.ts so the stops line up with the ticks). */
export const STRIDE = 30;

export const FIGURE: FigureDef<View> = {
  id: "demo",
  read: (vars) => {
    const v = parseVars(vars);
    return { count: asInt(v.count, "count") };
  },
  poseOf: (view, ctx) => ({
    move: { token: [view.count * STRIDE, 0, 0] },
    on: { lamp: isViolation(ctx) },
    text: { digits: String(view.count) },
  }),
  infoOf: (view, ctx) => {
    const violated = isViolation(ctx);
    const action = ctx.state.action ?? "Init";
    return {
      readout: `${action} · count ${view.count}`,
      spoken:
        ctx.state.step === 0
          ? `The counter starts at ${view.count}.`
          : violated
            ? `${action} takes the counter to ${view.count}, past its limit: ${ctx.trace.violated} is violated.`
            : `${action} moves the counter to ${view.count}.`,
      violated,
    };
  },
};

export const CARD: CardMeta = {
  fig: "Fig 0",
  title: "Fixture counter",
  hint: "← → step · space plays",
  caption: "Fixture only. Two pushes take the counter to 2, past its limit; the fixed guard stops at 1.",
  keys: ["token: the counter's value", "red lamp: the limit is broken"],
  label: "Fixture counter. Arrow keys step through the trace, Home and End jump to its ends, Space plays.",
};

export const MODELS: FigureModels = {
  default: modelFromTrace(FIGURE, TRACES.buggy),
  fixed: modelFromTrace(FIGURE, TRACES["fixed-witness"]),
};

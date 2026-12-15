/**
 * The figure's own sentence for a change of a run the lesson shows (a run the script has no caption for):
 * pure, from the figure's model (no art, no DOM), so the server's frame and the browser's say the same.
 * A run the figure cannot pose gives null, and the lesson says the script's sentence instead.
 */
import type { FigureModule } from "../../../figures/registry.ts";
import { modelFromTrace } from "../../../figures/runtime/trace.ts";
import type { StepperModel } from "../../../figures/runtime/types.ts";
import { FIGURE as TICKET } from "../../../figures/ticket/model.ts";
import type { FigureWords } from "./panel.ts";
import { traceOfRun, type Run } from "./runs.ts";

type FigureDef = NonNullable<FigureModule["FIGURE"]>;

/** The figures a lesson draws, by id (a lesson's script names one). */
const MODELS: Readonly<Record<string, FigureDef>> = { ticket: TICKET };

/** One model per run and kind: a run is a value the engine keeps, so each is posed once. */
const built = new WeakMap<Run, Map<"buggy" | "fixed", StepperModel | null>>();

const modelOf = (figure: FigureDef, id: string, spec: string, run: Run, kind: "buggy" | "fixed"): StepperModel | null => {
  const kinds = built.get(run) ?? new Map<"buggy" | "fixed", StepperModel | null>();
  built.set(run, kinds);
  const hit = kinds.get(kind);
  if (hit !== undefined) return hit;
  let model: StepperModel | null = null;
  try {
    const candidate = modelFromTrace(figure, traceOfRun(run, id, spec, kind));
    for (let step = 0; step < candidate.count; step += 1) candidate.infoAt(step);
    model = candidate;
  } catch (error) {
    // The figure host reports it (`Failed { reason: "live" }`) and the box says so; the words fall back to the script's.
    console.error(`[lesson] figure "${id}" cannot pose the ${kind} run of ${spec}, so the words fall back to the script's:`, error);
    model = null;
  }
  kinds.set(kind, model);
  return model;
};

/** The words of figure `id` for runs of `spec` (the spec's module name). Throws for a figure the lesson does not know. */
export const figureWordsFor = (id: string, spec: string): FigureWords => {
  const figure = MODELS[id];
  if (figure === undefined) throw new Error(`[lesson] no figure model "${id}" for the lesson's words: the words module has no entry for it`);
  return (run, step, kind) => modelOf(figure, id, spec, run, kind)?.infoAt(step).spoken ?? null;
};

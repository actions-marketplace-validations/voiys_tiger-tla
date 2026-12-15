/**
 * The drawing beside the lesson: the chapter's figure (src/figures/<id>, FIGURES[id] in registry.ts), driven
 * by the run on screen. DOM code inside functions only (module scope stays Worker-safe).
 *
 * - Until the figure is registered, or while its chunk loads, the box stays reserved and empty; the values
 *   line under it always says where the run is.
 * - Each run becomes a model with `modelFromTrace(FIGURE, trace)`; every step is posed and described up
 *   front, so a state the figure cannot show (its `read`, `poseOf` or `infoOf` throws) is found before
 *   anything moves. Then the drawing is hidden and one sentence says so; the lesson goes on.
 * - The stage is the stepper's slider: arrow keys move the drawing through the run on screen, and the
 *   lesson follows (`onSeek`).
 */
import { FIGURES, type FigureModule } from "../../../figures/registry.ts";
import { mountStepper, type StepperController } from "../../../figures/runtime/stepper.ts";
import { modelFromTrace } from "../../../figures/runtime/trace.ts";
import type { FigureArt, StepperModel } from "../../../figures/runtime/types.ts";
import type { FigureWords, PanelView } from "./panel.ts";
import { traceOfRun, type Run } from "./runs.ts";
import { LESSON_COPY } from "./script.ts";

export interface Stage {
  /** Show this run at this step (null: nothing on the drawing). */
  readonly show: (drawing: PanelView["drawing"]) => void;
  /** The figure's own sentence for a step, when the figure is loaded and can draw the run. */
  readonly words: FigureWords;
  /** True once the figure's art and model are in. */
  readonly ready: () => boolean;
  readonly destroy: () => void;
}

interface Built {
  readonly run: Run;
  readonly kind: "buggy" | "fixed";
  /** Null when the figure cannot show this run. */
  readonly model: StepperModel | null;
}

export interface StageOptions {
  readonly figure: string;
  readonly spec: string;
  /** Words of the stage slider. */
  readonly label: string;
  readonly onSeek: (step: number) => void;
  /** The figure's chunk arrived (re-render: captions may now come from it). */
  readonly onReady: () => void;
}

export function createStage(box: HTMLElement, note: HTMLElement, options: StageOptions): Stage {
  const doc = box.ownerDocument;
  let destroyed = false;
  let loaded: { readonly art: FigureArt; readonly module: FigureModule } | null = null;
  let stepper: StepperController | null = null;
  let root: HTMLElement | null = null;
  let built: Built | null = null;
  let wanted: PanelView["drawing"] = null;
  /** The step the lesson last asked for: a stepper step that differs came from the reader. */
  let asked = -1;
  const cache = new WeakMap<Run, Built>();

  const build = (run: Run, kind: "buggy" | "fixed"): Built => {
    const hit = cache.get(run);
    if (hit !== undefined && hit.kind === kind) return hit;
    const figure = loaded?.module.FIGURE;
    if (figure === undefined) throw new Error(`[lesson] figure "${options.figure}" has no FIGURE`);
    let model: StepperModel | null = null;
    try {
      const candidate = modelFromTrace(figure, traceOfRun(run, options.figure, options.spec, kind));
      for (let step = 0; step < candidate.count; step += 1) {
        candidate.stateAt(step);
        candidate.infoAt(step);
      }
      model = candidate;
    } catch (error) {
      // Said on screen in one sentence, and here in full.
      console.error(`[lesson] the drawing cannot show this run: ${(error as Error).message}`);
    }
    const next: Built = { run, kind, model };
    cache.set(run, next);
    return next;
  };

  const setNote = (text: string | null): void => {
    note.textContent = text ?? "";
    note.hidden = text === null;
    if (root !== null) root.hidden = text !== null;
  };

  const render = (): void => {
    if (destroyed || loaded === null) return;
    const drawing = wanted;
    if (drawing === null) return;
    const next = build(drawing.run, drawing.kind);
    if (next.model === null) {
      setNote(LESSON_COPY.noDrawing);
      built = next;
      return;
    }
    setNote(null);
    asked = drawing.step;
    if (stepper === null) {
      if (root === null) throw new Error("[lesson] the drawing's root is missing");
      stepper = mountStepper(root, loaded.art, next.model, {
        initialStep: drawing.step,
        onStep: (step) => {
          if (step !== asked) options.onSeek(step);
        },
      });
    } else if (built?.run !== next.run || built.kind !== next.kind || built.model === null) {
      // A new run: jump (no tween across runs), then the lesson steps it.
      stepper.setModel(next.model, { step: drawing.step, instant: true });
    } else if (stepper.step() !== drawing.step) {
      stepper.goTo(drawing.step);
    }
    built = next;
  };

  const entry = FIGURES[options.figure];
  if (entry !== undefined) {
    Promise.all([entry.art(), entry.module()]).then(
      ([art, module]) => {
        if (destroyed) return;
        if (module.FIGURE === undefined) {
          console.error(`[lesson] figure "${options.figure}" exports no FIGURE`);
          setNote(`${LESSON_COPY.noDrawingLoad} the figure has no FIGURE.`);
          return;
        }
        loaded = { art, module };
        root = doc.createElement("div");
        root.className = "iso ls-fig";
        const stage = doc.createElement("div");
        stage.className = "ls-fig-stage";
        stage.dataset.stage = "";
        stage.dataset.label = options.label;
        root.append(stage);
        // The stepper's readout, counter and status: the lesson says these itself (one live region), so they stay hidden and silent.
        for (const name of ["readout", "stepcount", "status"]) {
          const quiet = doc.createElement("span");
          quiet.hidden = true;
          quiet.setAttribute(`data-${name}`, "");
          root.append(quiet);
        }
        box.prepend(root);
        box.dataset.figure = "drawn";
        render();
        options.onReady();
      },
      (error: unknown) => {
        if (destroyed) return;
        const message = error instanceof Error ? error.message : String(error);
        console.error(`[lesson] the drawing did not load: ${message}`);
        setNote(`${LESSON_COPY.noDrawingLoad} ${message}`);
      },
    );
  }

  return {
    show: (drawing) => {
      wanted = drawing;
      render();
    },
    words: (run, step, kind) => {
      if (loaded === null) return null;
      const model = build(run, kind).model;
      return model === null ? null : model.infoAt(step).spoken;
    },
    ready: () => loaded !== null,
    destroy: () => {
      if (destroyed) return;
      destroyed = true;
      stepper?.destroy();
      stepper = null;
    },
  };
}

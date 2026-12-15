/**
 * The two regions of a chapter drawn by their own code: the toy and the state
 * graph. Each is a custom-element host the view leaves empty; the Worker fills it with its first frame
 * (`tiger-toy`: the toy at its start, firstFrames.gen.ts; `tiger-state-graph`: the graph's skeleton,
 * studioMarkup.ts), and its mount attaches the runtime to those nodes, or writes the same frame first
 * after a client navigation.
 *
 * The chapter's Model tells a region what to show through the mount's args (`changes`); the region
 * tells the chapter what the reader did through the mount's stream (`Mount.map` in the view). The toy's
 * own simulation, animation and timers, and the graph's layout and roving focus, live in the region
 * and end with its element.
 */
import { Effect, Queue, Schema, Stream } from "effect";
import { Mount, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import type { ToyMountContext } from "../../contracts.ts";
import { mountStateGraph } from "./engine/graph.ts";
import { ChapterSlug } from "./schemas.ts";
import { CheckResult } from "./check.ts";
import { WalkStep } from "./studio.ts";
import { CHECK_EVENT } from "./toys/chrome.ts";
import { TOYS } from "./toys/registry.ts";
import { LEARN_CHAPTERS } from "./chapters/index.ts";

/** `<tiger-toy>`: defined in entry.ts before hydration, filled by the Worker. */
export const ToyHost = Html.customElement({ tag: "tiger-toy" });
/** `<tiger-state-graph>`: defined in entry.ts before hydration, filled by the Worker. */
export const StateGraphHost = Html.customElement({ tag: "tiger-state-graph" });

/** What the reader did in the toy. */
export const ToyEvent = UiSchema.TaggedEnum({
  FiredAction: { tag: Schema.String },
  HoveredAction: { tag: Schema.NullOr(Schema.String) },
  PickedState: { state: Schema.Number },
  ClickedCheck: {},
});
export type ToyEvent = typeof ToyEvent.Type;

/** What the reader did in the graph. */
export const GraphEvent = UiSchema.TaggedEnum({
  PickedState: { state: Schema.Number },
  HoveredEdge: { action: Schema.NullOr(Schema.String) },
});
export type GraphEvent = typeof GraphEvent.Type;

const chapterOf = (slug: string) => {
  const chapter = LEARN_CHAPTERS.find((entry) => entry.slug === slug);
  if (chapter === undefined) throw new Error(`[learn] no chapter "${slug}"`);
  return chapter;
};

/** The toy's view of the studio: the spec on screen, the result, the state showing, the step lit elsewhere. */
export const ToyArgs = {
  slug: ChapterSlug,
  which: Schema.Literals(["starter", "fixed"]),
  result: Schema.NullOr(CheckResult),
  activeStep: Schema.Number,
  activeAction: Schema.NullOr(Schema.String),
  highlightedAction: Schema.NullOr(Schema.String),
};

/** Mounts the chapter's toy on its host (adopting the served first frame) and follows the studio. */
export const AttachToy = Mount.makeStream("AttachToy", { args: ToyArgs, beforeCommit: true }, (node: HTMLElement, first, changes) =>
  Stream.callback<ToyEvent>(
    Effect.fnUntraced(function* (queue) {
      const offer = (event: ToyEvent): void => void Queue.offerUnsafe(queue, event);
      const contextOf = (args: typeof first): ToyMountContext => {
        const chapter = chapterOf(args.slug);
        return {
          spec: args.which === "starter" ? chapter.starterSpec : chapter.fixedSpec,
          wasmResult: args.result,
          activeStep: args.activeStep,
          activeAction: args.activeAction,
          highlightedAction: args.highlightedAction,
          onFireAction: (tag) => offer(ToyEvent.FiredAction({ tag })),
          onHoverAction: (tag) => offer(ToyEvent.HoveredAction({ tag })),
          onSelectStep: (state) => offer(ToyEvent.PickedState({ state })),
        };
      };
      // The chrome's Check (beside Reset) is the chapter's: it bubbles a `learn-check` event on the host.
      yield* Effect.acquireRelease(
        Effect.sync(() => {
          const onCheck = (): void => offer(ToyEvent.ClickedCheck());
          node.addEventListener(CHECK_EVENT, onCheck);
          return onCheck;
        }),
        (onCheck) => Effect.sync(() => node.removeEventListener(CHECK_EVENT, onCheck)),
      );
      const toy = yield* Effect.acquireRelease(
        Effect.sync(() => TOYS[first.slug].mount(node, contextOf(first))),
        (controller) => Effect.sync(() => controller.destroy()),
      );
      yield* Stream.runForEach(changes, (args) => Effect.sync(() => toy.update(contextOf(args)))).pipe(Effect.forkScoped);
    }),
  ),
);

/** The graph's view of the studio. */
export const StateGraphArgs = {
  slug: ChapterSlug,
  idBase: Schema.String,
  result: Schema.NullOr(CheckResult),
  walk: Schema.Array(WalkStep),
  cursor: Schema.Number,
  highlightedAction: Schema.NullOr(Schema.String),
  violatedState: Schema.NullOr(Schema.Number),
};

/** Mounts the state graph on its host (adopting the served skeleton) and follows the studio. */
export const AttachStateGraph = Mount.makeStream("AttachStateGraph", { args: StateGraphArgs, beforeCommit: true }, (node: HTMLElement, first, changes) =>
  Stream.callback<GraphEvent>(
    Effect.fnUntraced(function* (queue) {
      const toy = TOYS[first.slug];
      const graph = yield* Effect.acquireRelease(
        Effect.sync(() =>
          mountStateGraph(node, {
            result: first.result,
            walk: first.walk,
            cursor: first.cursor,
            highlightedAction: first.highlightedAction,
            violatedState: first.violatedState,
            describe: toy.describe,
            label: toy.label,
            idBase: first.idBase,
            onSelectState: (state) => void Queue.offerUnsafe(queue, GraphEvent.PickedState({ state })),
            onHoverAction: (action) => void Queue.offerUnsafe(queue, GraphEvent.HoveredEdge({ action })),
          }),
        ),
        (handle) => Effect.sync(() => handle.destroy()),
      );
      yield* Stream.runForEach(changes, (args) =>
        Effect.sync(() => graph.update({ result: args.result, walk: args.walk, cursor: args.cursor, highlightedAction: args.highlightedAction, violatedState: args.violatedState })),
      ).pipe(Effect.forkScoped);
    }),
  ),
);

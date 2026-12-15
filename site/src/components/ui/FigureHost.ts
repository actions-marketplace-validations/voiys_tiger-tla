/**
 * FigureHost: a figure on any page (MIGRATION.md section 5), one view function and one mount for home, docs,
 * the playground and a lesson.
 *
 *   FigureHost(h, { id: "oversell", fig: "Fig 1", load: "eager" })
 *   FigureHost(h, { id: "lease", fig: "Fig 2", load: "near", caption: HOME.leaseCaption })
 *   FigureHost(h, { id: "oracle", load: "near", step: model.step, variant: model.variant }, (event) =>
 *     event._tag === "Stepped" ? Message.MovedFigure({ step: event.step }) : Component.noop)
 *   FigureHost(h, { id, load: "none", controls: false, live: model.trace, step: model.step }, onFigure)
 *   FigureHost(h, { id: "ticket", load: "eager", plate: false, stageLabel, step, live: model.run }, onDrawing)
 *
 * - The view draws an empty `<tiger-figure class="fig-host" data-…>` (entry.ts defines the tag before
 *   hydrating, so hydration keeps what is inside). The Worker's filler (src/figures/fill.ts) puts the first
 *   frame in it from those attributes; `load: "none"` stays empty (`data-first-frame="view"`).
 * - `AttachFigure` attaches the figure's runtime to the nodes that are there, or writes the same first frame
 *   itself when there are none (a client navigation; `load: "none"`). It never changes the host's size.
 * - The page drives the figure with args: a new `step` moves it, a new `variant` switches it, a new `live`
 *   run replaces the one it shows. What the figure does comes back as `FigureEvent`s, mapped by `on` to the
 *   page's messages (`Stepped` when a move is asked for, `Landed` when the drawing comes to rest, `Ready`,
 *   `ChangedVariant`, `Failed`). An event the page does not map sends nothing.
 * - The drawing's state (the stepper, a tween, a timer) lives in the region and goes with its mount.
 */
import { Effect, Queue, Stream } from "effect";
import { Component, Mount } from "effect/ui";
import { Html } from "effect/ui/html";

import { attachFigure, type FigureEvent } from "../../figures/attach.ts";
import { checkFigureArgs, FigureHostArgs, figureHostAttrs } from "../../figures/hostArgs.ts";

export type { FigureEvent } from "../../figures/attach.ts";
export { FigureHostArgs } from "../../figures/hostArgs.ts";

/** The host element (`display: block` in tokens.css; defined in entry.ts before hydration). */
export const FigureElement = Html.customElement({ tag: "tiger-figure" });

/**
 * Attaches the figure's runtime to its host for as long as the host lives: one stream of `FigureEvent`s,
 * new args through `changes` (published only when they differ by the Schema's equivalence).
 */
export const AttachFigure = Mount.makeStream("AttachFigure", { args: FigureHostArgs }, (node: HTMLElement, args, changes) =>
  Stream.callback<FigureEvent>((queue) =>
    Effect.gen(function* () {
      const figure = yield* Effect.acquireRelease(
        Effect.sync(() => attachFigure(node, args, { emit: (event) => Queue.offerUnsafe(queue, event) })),
        (attached) => Effect.sync(() => attached.destroy()),
      );
      yield* Stream.runForEach(changes, (next) => Effect.sync(() => figure.update(next))).pipe(Effect.forkScoped);
    }),
  ),
);

const ignore = (): Component.Noop => Component.noop;

/** The figure's host: an empty `tiger-figure` with the args as `data-*`, and the mount that runs it. */
export const FigureHost = <M>(h: Html.H<M>, args: FigureHostArgs, on: (event: FigureEvent) => M | Component.Noop = ignore) => {
  checkFigureArgs(args, args.live !== undefined);
  return FigureElement(h)
    .attrs({ class: "fig-host", ...figureHostAttrs(args) })
    .onMount(AttachFigure(args).pipe(Mount.map(on)));
};

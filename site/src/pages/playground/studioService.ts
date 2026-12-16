/**
 * The page's Studio as a service: one per page instance (`Component.provide(..., { local: true })`),
 * owning the third-party widgets (CodeMirror + LSP, the visualizer and its bus) through studio.ts.
 *
 * - The editor and the graph are mounts on their empty custom-element hosts. Each reports what happens
 *   inside it as a stream of the page's Messages (`Mount.makeStream`): edits, diagnostics, readiness,
 *   steps, playback.
 * - The Commands that drive the widgets (go to a step, play, go to a line, clear, mark the fix) and the
 *   checker's Commands are Layers over this service.
 * - The checker is the app's `WasmClient` service (src/wasm, provided once at the root): the checker's
 *   Commands call it, and the editor's language server reaches it through `StudioLsp`.
 * - Building it touches no DOM and starts no worker (`WasmClient` is lazy), so the server builds it
 *   too and never uses it: mounts and Commands do not run on the server.
 */
import { Context, Effect, Fiber, FiberSet, Layer, PubSub, Queue, Schema, Stream } from "effect";
import { Component, Mount } from "effect/ui";

import type { CheckResult as FigureCheckResult } from "../../figures/runtime/trace.ts";
import { WasmClient, type WasmClientError } from "../../wasm/WasmClient.ts";
import { ClearResult, GoStep, GotoLine, MarkFix, PeekChecker, RunCheck, SetPlaying, WatchChecker } from "./commands.ts";
import { PlaygroundMessage as Msg, type PlaygroundMessage } from "./messages.ts";
import type { Summary } from "./model.ts";
import { Studio, type StudioEvent, type StudioLsp } from "./studio.ts";

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/**
 * The language server in the editor's callback shape, over the app's `WasmClient`. The editor calls back
 * outside any Effect, so every Effect it starts runs in this Layer's scope (`FiberSet`): when the page
 * goes, the reader and any send in flight are interrupted with it. The server's messages are read (one
 * fiber) from the first listener on, and a failed session is reported once through `failed` (the next
 * `ready` starts a fresh worker). Nothing runs until the editor connects, so the server never starts a worker.
 */
const studioLsp = (wasm: typeof WasmClient.Service, failed: (error: WasmClientError) => void) =>
  Effect.gen(function* () {
    const fibers = yield* FiberSet.make();
    const run = yield* FiberSet.runtime(fibers)();
    const runPromise = yield* FiberSet.runtimePromise(fibers)();
    const listeners = new Set<(message: string) => void>();
    let reader: Fiber.Fiber<void> | null = null;
    const read = wasm.lsp.messages.pipe(
      Stream.runForEach((message) => Effect.sync(() => listeners.forEach((listener) => listener(message)))),
      Effect.catch((error) => Effect.sync(() => failed(error))),
      Effect.ensuring(Effect.sync(() => (reader = null))),
    );
    const lsp: StudioLsp = {
      ready: () => runPromise(wasm.whenReady),
      send: (message) => {
        run(wasm.lsp.send(message).pipe(Effect.catch((error) => Effect.sync(() => failed(error)))));
      },
      onMessage: (listener) => {
        listeners.add(listener);
        reader ??= run(read);
        return () => listeners.delete(listener);
      },
    };
    return lsp;
  });

class PlaygroundStudio extends Context.Service<
  PlaygroundStudio,
  {
    readonly studio: Studio;
    /** Every event the widgets report; each mount reads its own kinds. */
    readonly events: Stream.Stream<StudioEvent>;
  }
>()("playground/Studio") {
  static readonly layer = Layer.effect(
    PlaygroundStudio,
    Effect.gen(function* () {
      const hub = yield* PubSub.unbounded<StudioEvent>();
      const wasm = yield* WasmClient;
      const emit = (event: StudioEvent) => PubSub.publishUnsafe(hub, event);
      // A stopped check took the language server's session with its worker: the editor starts a new one.
      // Any other loss is the widget's failure, said on the page.
      let studio: Studio | null = null;
      const lsp = yield* studioLsp(wasm, (error) =>
        error.reason === "stopped" ? studio?.reconnectLsp() : emit({ _tag: "WidgetFailed", widget: "lsp", message: error.message }),
      );
      studio = new Studio(lsp, emit);
      yield* Effect.addFinalizer(() => Effect.sync(() => studio.dispose()));
      return PlaygroundStudio.of({ studio, events: Stream.fromPubSub(hub) });
    }),
  );
}

// ---------------------------------------------------------------------------
// Mounts
// ---------------------------------------------------------------------------

/** What the editor reports, as the page's Messages (others are not the editor's). */
const editorMessage = (event: StudioEvent): PlaygroundMessage | undefined => {
  switch (event._tag) {
    case "Edited":
      return Msg.ChangedSpec({ file: event.file, text: event.text });
    case "Diagnostics":
      return Msg.ChangedDiagnostics({ file: event.file, errors: event.errors, warnings: event.warnings });
    case "Shortcut":
      return Msg.PressedRunInEditor();
    case "EditorReady":
      return Msg.ReadiedEditor();
    case "EditorFailed":
      return Msg.FailedEditor({ message: event.message });
    case "WidgetFailed":
      return event.widget === "lsp" ? Msg.FailedWidget({ widget: "lsp", message: event.message }) : undefined;
    default:
      return undefined;
  }
};

/** What the drawing reports. */
const graphMessage = (event: StudioEvent): PlaygroundMessage | undefined => {
  switch (event._tag) {
    case "Step":
      return Msg.MovedStep({ index: event.index, source: event.source });
    case "Playback":
      return Msg.ChangedPlayback({ playing: event.playing });
    case "Scrolls":
      return Msg.ChangedScrolls({ scrolls: event.scrolls });
    case "WidgetFailed":
      return event.widget === "graph" ? Msg.FailedWidget({ widget: "graph", message: event.message }) : undefined;
    default:
      return undefined;
  }
};

/**
 * CodeMirror in the `tiger-editor` host, for as long as the host lives. It follows the Model's text
 * through `changes`: a loaded example arrives, and the reader's own typing (already the editor's) is
 * not written back.
 */
export const AttachEditor = Mount.makeStream(
  "AttachEditor",
  { args: { tla: Schema.String, cfg: Schema.String } },
  (node: HTMLElement, { tla, cfg }, changes) =>
    Stream.callback<PlaygroundMessage, never, PlaygroundStudio>(
      Effect.fnUntraced(function* (queue) {
        const { studio, events } = yield* PlaygroundStudio;
        Queue.offerUnsafe(queue, Msg.MountedEditor());
        // Listen before attaching: the editor's "ready" comes at once when the assets are already in.
        yield* Stream.runForEach(events, (event) =>
          Effect.sync(() => {
            const message = editorMessage(event);
            if (message !== undefined) Queue.offerUnsafe(queue, message);
          }),
        ).pipe(Effect.forkScoped);
        yield* Effect.acquireRelease(
          Effect.sync(() => {
            studio.setDocs(tla, cfg);
            studio.attachWorkspace(node);
            void studio.boot();
          }),
          () => Effect.sync(() => studio.detachWorkspace()),
        );
        yield* Stream.runForEach(changes, (next) =>
          Effect.sync(() => {
            const current = studio.currentDocs();
            if (current.tla !== next.tla || current.cfg !== next.cfg) studio.setDocs(next.tla, next.cfg);
          }),
        ).pipe(Effect.forkScoped);
      }),
    ),
);

/** The state graph in the `tiger-graph` host. The result arrives through the Studio's bus (RunCheck). */
export const AttachGraph = Mount.makeStream("AttachGraph", {}, (node: HTMLElement) =>
  Stream.callback<PlaygroundMessage, never, PlaygroundStudio>(
    Effect.fnUntraced(function* (queue) {
      const { studio, events } = yield* PlaygroundStudio;
      yield* Stream.runForEach(events, (event) =>
        Effect.sync(() => {
          const message = graphMessage(event);
          if (message !== undefined) Queue.offerUnsafe(queue, message);
        }),
      ).pipe(Effect.forkScoped);
      yield* Effect.acquireRelease(
        Effect.sync(() => {
          studio.attachVisualizer(node);
          void studio.boot();
        }),
        () => Effect.sync(() => studio.detachVisualizer()),
      );
    }),
  ),
);

// ---------------------------------------------------------------------------
// The Commands' Layers
// ---------------------------------------------------------------------------

const silent = <A>(run: (studio: Studio, args: A) => void) =>
  Effect.gen(function* () {
    const { studio } = yield* PlaygroundStudio;
    return (args: A) =>
      Effect.sync(() => {
        run(studio, args);
        return Component.noop;
      });
  });

/**
 * Everything the page needs from its Studio: the service itself (for the mounts) and the Commands over
 * it, all on ONE Studio per page instance.
 */
export const studioLayer = Layer.mergeAll(
  GoStep.toLayer(silent<{ readonly index: number }>((studio, { index }) => studio.goStep(index))),
  SetPlaying.toLayer(silent<{ readonly on: boolean }>((studio, { on }) => studio.setPlaying(on))),
  GotoLine.toLayer(silent<{ readonly file: "tla" | "cfg"; readonly line: number; readonly col: number | null }>((studio, { file, line, col }) => studio.gotoLine(file, line, col))),
  ClearResult.toLayer(silent<{}>((studio) => studio.clearResult())),
  MarkFix.toLayer(silent<{ readonly names: ReadonlyArray<string> }>((studio, { names }) => studio.markFix(names))),
  PeekChecker.toLayer(
    Effect.gen(function* () {
      const wasm = yield* WasmClient;
      return () => wasm.isReady.pipe(Effect.map((warm) => Msg.PeekedChecker({ warm })));
    }),
  ),
  WatchChecker.toLayer(
    Effect.gen(function* () {
      const wasm = yield* WasmClient;
      return () =>
        wasm.whenReady.pipe(
          Effect.as(Msg.LoadedChecker()),
          Effect.catch((error) =>
            // The reader gets plain words (states.ts "failedLoad"); the browser's own message is for the console.
            Effect.logError(`[playground] the checker could not start (${error.reason})`, error.cause).pipe(Effect.as(Msg.FailedChecker({ message: error.message }))),
          ),
        );
    }),
  ),
  RunCheck.toLayer(
    Effect.gen(function* () {
      const { studio } = yield* PlaygroundStudio;
      const wasm = yield* WasmClient;
      return ({ seq, flags, presetId, title, tla, cfg, figure }) =>
        Effect.gen(function* () {
          yield* Effect.tryPromise({ try: () => studio.boot(), catch: messageOf });
          const result = yield* wasm
            .check({ tla, cfg, deadlock: flags.deadlock, symbolic: flags.symbolic, symmetry: flags.symmetry, graph: true })
            .pipe(Effect.mapError((error) => error.message));
          // Whatever the status, the run ends as a Message: a throw here would end the page's runtime.
          const summary: Summary = yield* Effect.try({ try: () => studio.showResult(result, { presetId, title, tla, cfg }), catch: messageOf });
          const live =
            figure === null
              ? null
              : yield* Effect.tryPromise({
                  try: () => import("./liveFigure.ts").then(({ figureOf }) => figureOf(figure, result as unknown as FigureCheckResult)),
                  catch: messageOf,
                });
          return Msg.CompletedCheck({ seq, summary, figure: live });
        }).pipe(
          Effect.catch((message) =>
            Effect.sync(() => {
              console.error("[tiger-tla] playground check failed:", message);
              studio.clearResult();
              return Msg.FailedCheck({ seq, message });
            }),
          ),
        );
    }),
  ),
).pipe(Layer.provideMerge(PlaygroundStudio.layer));

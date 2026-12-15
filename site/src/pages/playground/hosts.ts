/**
 * The playground's three imperative regions as empty custom-element hosts with their mounts
 * (MIGRATION.md section 5). The server leaves them empty on purpose (`data-first-frame="view"`): the
 * editor's first frame is the spec the view draws beside its host, the graph has nothing to draw before
 * a check, and the figure exists only after one.
 */
import { Component } from "effect/ui";
import { Html as HtmlBuilder, type Html } from "effect/ui/html";

import { FigureHost } from "../../components/ui/FigureHost.ts";
import { PlaygroundMessage as Msg, type PlaygroundMessage } from "./messages.ts";
import type { Docs, FigureState } from "./model.ts";
import { AttachEditor, AttachGraph } from "./studioService.ts";

type H = Html.H<PlaygroundMessage>;

const EditorElement = HtmlBuilder.customElement({ tag: "tiger-editor" });
const GraphElement = HtmlBuilder.customElement({ tag: "tiger-graph" });

/** CodeMirror's host. The files follow the Model (null while a source loads: the editor waits empty). */
export const EditorHost = (h: H, files: Docs | null) =>
  EditorElement(h)
    .attrs({ class: "pg-editor-cm", "data-first-frame": "view" })
    .onMount(AttachEditor({ tla: files?.tla ?? "", cfg: files?.cfg ?? "" }));

/** The state graph's host: as wide as the drawing needs, so a long path scrolls in its region. */
export const GraphHost = (h: H, minWidth: number) =>
  GraphElement(h)
    .attrs({ class: "pg-graph-host", "data-first-frame": "view", style: `--pg-graph-min:${Math.round(minWidth)}px` })
    .onMount(AttachGraph());

/**
 * The example's figure, driven by the trace stepper (one counter): no controls of its own, the run it
 * draws is the checker's (`live`), posed at the trace's step. A step taken on the drawing itself moves the
 * trace; a run the figure cannot read is said in its place.
 */
export const figureHost = (h: H, figure: Extract<FigureState, { readonly status: "shown" }>, step: number) =>
  FigureHost(h, { id: figure.id, load: "none", controls: false, live: figure.live, step }, (event) =>
    event._tag === "Stepped" && event.by === "reader"
      ? Msg.ClickedStep({ index: event.step })
      : event._tag === "Failed" && event.reason === "live"
        ? Msg.FailedFigureRun({ message: event.message })
        : Component.noop,
  );

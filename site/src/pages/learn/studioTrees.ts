/**
 * The first frame of the studio's parts as DOM-free markup: the state-graph part and the challenge
 * part. The Worker serves this markup inside the chapter page (tree.ts), and the studio (studio.ts,
 * graph.ts) renders the very same markup when it mounts and then only attaches listeners and fills
 * in values, so the page does not move when the app takes over. Imports no DOM code and no CSS.
 *
 * Elements the studio needs carry a `data-part` name; the studio looks them up by it.
 */
import type { LearnChapterDef } from "../../contracts.ts";
import { details } from "../../ui/components.ts";
import { el, escapeText, toHtml, type UiElement } from "../../ui/tree.ts";
import { inline } from "./inline.ts";

/** The id of the graph cell's heading: the example's Check takes the reader there. */
export const GRAPH_HEADING_ID = "learn-graph-title";

/** Id prefix of a chapter's spec view (the served markup and the live widget use the same). */
export const specIdBase = (slug: string): string => `learn-spec-${slug}`;

/** Id prefix of a chapter's state graph. */
export const graphIdBase = (slug: string): string => `learn-graph-${slug}`;

/** Id of the toy's host (the toy derives its own ids from it). */
export const TOY_HOST_ID = "learn-toy";

/** What the graph part says before the checker has run. */
export const GRAPH_IDLE_SENTENCE = "The checker has not run yet. It runs in this page the first time you press a step.";
/** What the challenge part says before a check. */
export const CHALLENGE_IDLE_SENTENCE = "Change the spec above, then press Check.";

/** A status line: a hidden tag, then one ink sentence. */
const verdictLine = (sentence: string): UiElement =>
  el("p", { class: "learn-verdict", role: "status", "aria-live": "polite", "data-part": "verdict" }, [
    el("span", { class: "ui-tag", hidden: true, "data-part": "tag" }),
    el("span", { class: "learn-verdict-text", "data-part": "sentence" }, [sentence]),
  ]);

const lineButton = (label: string, part: string): UiElement =>
  el("button", { class: "ui-btn ui-btn--line", type: "button", "data-part": part }, [label]);

/** The graph's own skeleton (graph.ts fills the drawing, the summary and the list). */
export const graphSkeleton = (idBase: string): ReadonlyArray<UiElement> => [
  el("p", { class: "lg-summary" }),
  el("div", { class: "lg-scroll", role: "region", "aria-label": "State graph, scrolls sideways", hidden: true }, [
    el("svg", { class: "lg-svg", role: "listbox", "aria-label": "Every state the checker found", "aria-describedby": `${idBase}-hint`, focusable: "false" }),
  ]),
  el("p", { class: "lg-empty", hidden: true }),
  el("p", { class: "sr-only lg-hint", id: `${idBase}-hint` }, ["Arrow keys move between states. Enter shows the focused one in the example and the spec."]),
  el("ol", { class: "sr-only lg-list", "aria-label": "Every state, as a list" }),
];

/** The graph part before the checker has run: the verdict line, Find every state, the empty graph, the hidden controls. */
export const graphPartHtml = (idBase: string): string =>
  toHtml([
    verdictLine(GRAPH_IDLE_SENTENCE),
    el("div", { class: "ui-actions learn-run", "data-part": "run-row" }, [lineButton("Find every state", "run")]),
    el("div", { class: "learn-graph", "data-part": "graph" }, graphSkeleton(idBase)),
    el("div", { class: "learn-trace-controls ui-actions", role: "group", "aria-label": "Step through the path", hidden: true, "data-part": "controls" }, [
      lineButton("Previous step", "prev"),
      lineButton("Play", "play"),
      lineButton("Next step", "next"),
      el("span", { class: "learn-position", "data-part": "position" }),
    ]),
    el("p", { class: "learn-now", "data-part": "now" }),
  ]);

/** The id of a chapter's editor (its label points at it). */
export const editorId = (slug: string): string => `learn-editor-${slug}`;

/** The editor shows at least this many lines. */
export const editorRows = (tla: string): number => Math.max(8, tla.split("\n").length);

/**
 * The challenge part before a check: the editor with the starter spec, Check, the verdict line, the
 * hint, then Apply fix and Back to the starting spec (text buttons, never beside Check).
 */
export const challengePartHtml = (chapter: Pick<LearnChapterDef, "slug" | "starterSpec" | "challenge">): string => {
  const id = editorId(chapter.slug);
  const tla = chapter.starterSpec.lines.map((line) => line.tla).join("\n");
  const slot = "<div data-part=\"editor-slot\"></div>";
  const html = toHtml([
    el("div", { class: "learn-editor-frame" }, [
      el("div", { class: "learn-editor-bar" }, [el("label", { class: "learn-editor-title", for: id }, [`${chapter.starterSpec.moduleName}.tla, your copy`])]),
      el("div", { "data-part": "editor-slot" }),
    ]),
    el("div", { class: "ui-actions" }, [el("button", { class: "ui-btn ui-btn--solid", type: "button", "data-part": "check" }, ["Check"])]),
    verdictLine(CHALLENGE_IDLE_SENTENCE),
    details({ summary: "Hint", class: "learn-hint" }, [el("p", {}, inline(chapter.challenge.hint))]),
    el("p", { class: "learn-after-hint" }, [
      el("button", { class: "learn-text-btn", type: "button", "data-part": "fix" }, ["Apply fix"]),
      el("button", { class: "learn-text-btn", type: "button", "data-part": "reset" }, ["Back to the starting spec"]),
    ]),
  ]);
  if (!html.includes(slot)) throw new Error("[learn] the challenge markup lost its editor slot");
  // The kit's tree has no <textarea>; this one is written by hand, its text escaped like the rest.
  const textarea = `<textarea class="learn-editor" id="${id}" spellcheck="false" autocapitalize="off" autocomplete="off" wrap="off" rows="${editorRows(tla)}" data-part="editor">${escapeText(tla)}</textarea>`;
  return html.replace(slot, textarea);
};

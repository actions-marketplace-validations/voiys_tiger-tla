/**
 * The ids and fixed words of a chapter's studio, and the state graph's first frame as the Worker's host
 * filler writes it. DOM-free: the Worker imports it.
 */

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

const escapeAttribute = (value: string): string => value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/**
 * The graph's skeleton as the Worker's filler writes it into `<tiger-state-graph>` (a plain string: the
 * host registry is the one place trusted HTML enters a page). graph.ts writes the same when its host is empty (after a client navigation).
 */
export const graphPartSkeletonHtml = (idBase: string): string => {
  const id = escapeAttribute(idBase);
  return (
    '<p class="lg-summary"></p>' +
    '<div class="lg-scroll" role="region" hidden aria-label="State graph, scrolls sideways">' +
    `<svg class="lg-svg" role="listbox" focusable="false" aria-label="Every state the checker found" aria-describedby="${id}-hint"></svg>` +
    "</div>" +
    '<p class="lg-empty" hidden></p>' +
    `<p class="sr-only lg-hint" id="${id}-hint">Arrow keys move between states. Enter shows the focused one in the example and the spec.</p>` +
    '<ol class="sr-only lg-list" aria-label="Every state, as a list"></ol>'
  );
};

/** The id of a chapter's editor (its label points at it). */
export const editorId = (slug: string): string => `learn-editor-${slug}`;

/** The editor shows at least this many lines. */
export const editorRows = (tla: string): number => Math.max(8, tla.split("\n").length);


/**
 * Every visible string of the playground that is not a result state's (states.ts) or an example's
 * (examples.ts). Strings COPY.md does not cover are marked `(not in COPY.md)`.
 * DOM-free: the page, the Worker's Markdown mirror and the tests import it.
 */

/** (copy edit) The caption of a spec opened from a share link. The Worker's head says the same (server/seo.ts). */
export const SHARE_DESCRIPTION = "Opened from a shared link.";
/** (not in COPY.md) The served list of every example (shown without scripting). */
export const ALL_EXAMPLES = "All examples";
/** What a share IS, for its head (meta description, og, twitter) and its social card: one sentence, everywhere. */
export const SHARE_SUMMARY = "A TLA+ spec shared from the tiger-tla playground.";
/** The playground's own sentence, for `/playground`'s head and card (its Markdown twin opens with it). */
export const PLAYGROUND_SUMMARY = "Edit a TLA+ spec and check it in the browser tab. ttla runs as WebAssembly and prints the shortest trace that breaks a rule.";

/** (not in COPY.md) A `#spec=` link (a lesson hands its spec over this way): true for every way of arriving. */
export const LINK_TITLE = "Your spec";
export const LINK_DESCRIPTION = "Opened from a link.";

/** id of the visually hidden line that says why the controls are off while the editor loads. */
export const WAIT_REASON_ID = "pg-wait-reason";
/** (not in COPY.md) */
export const WAIT_REASON = "The editor is still loading.";

/** (not in COPY.md) Said after the example's title in the toolbar. */
export const TITLE_MARKS = { fixed: "fixed version", edited: "edited" } as const;
/** (not in COPY.md) The example button's name is "Example: <title>"; before anything is chosen, this. */
export const EXAMPLE_PREFIX = "Example: ";
export const NO_EXAMPLE = "Choose an example";

export type FlagName = "deadlock" | "symbolic" | "symmetry";
export type Flags = Readonly<Record<FlagName, boolean>>;
export const FLAG_NAMES: ReadonlyArray<FlagName> = ["deadlock", "symbolic", "symmetry"];

/** (not in COPY.md) The three checker switches, in plain words. */
export const OPTION_TEXT: Readonly<Record<FlagName, { readonly label: string; readonly hint: string }>> = {
  deadlock: { label: "Check for deadlock", hint: "Report a state where no step can run." },
  // The docs' name for `--symbolic` ("Symbolic mode"): it checks with a solver; the browser build has no `--prove`.
  symbolic: { label: "Symbolic mode", hint: "Check with a solver instead of listing every state. It can prove a rule holds at every depth." },
  symmetry: { label: "Use symmetry", hint: "Count states that differ only by swapping interchangeable values once." },
};
/** (not in COPY.md) */
export const OPTIONS_STALE = "Press Check to use the new options.";

/** (not in COPY.md) The editor keeps Tab for indenting. */
export const EDITOR_HINT = "In the editor, Tab indents. Press Escape, then Tab, to move on.";

/** (not in COPY.md) Said in place of the figure when an edit changed what the drawing reads. */
export const FIGURE_UNPARSED = "Your edit changed the variables this drawing reads, so the drawing is hidden. The trace below still shows every step.";

/** (not in COPY.md, the copy editor's trace line) Said after the verdict, before the stepper. */
export const STEP_THROUGH = "Step through to see how.";
/** COPY.md, Fig 1 plate: the stepper's key hint. */
export const STEPPER_HINT = "Arrow keys step, Home and End jump to the ends.";
/** (not in COPY.md) */
export const TRACE_CAPTION = "Every variable at each step of the trace. Changed values are marked.";
export const TRACE_KEY = " A boxed value changed in that step.";
export const CHANGED_MARK = " (changed)";

/** (not in COPY.md) The two buttons that move a Start here example between its versions. */
export const STORY_ACTIONS = { fixed: "Try the fix", buggy: "Back to the bug" } as const;
/** (not in COPY.md) After the fixed version passes, what the editor's marks are. */
export const FIX_MARKS_NOTE = "The marked lines in the editor are the fix.";
/** (not in COPY.md) The disclosure that holds the rule's name, the counts and the table. */
export const DETAILS_LABEL = "Details";
/** (not in COPY.md) */
export const STALE_NOTE = "You changed the spec after this check. Press Check to check it again.";
/** (not in COPY.md) The result pane without JavaScript. */
export const NO_SCRIPT_LINE = "The checker runs in this page and needs JavaScript. Turn it on to edit and check this spec.";
/** (not in COPY.md) */
export const gotoLabel = (file: "tla" | "cfg", line: string): string => `Go to ${file === "cfg" ? "config " : ""}line ${line}`;

/** (copy edit) The graph pane before a check. */
export const GRAPH_BEFORE = "Every state the checker finds is drawn here.";
/** (not in COPY.md) */
export const GRAPH_LEGEND = { path: "red: the path that breaks the rule", other: "grey: states the checker also visited" } as const;

/** (not in COPY.md) A share being fetched, missing or failed (after a client navigation to /p/:id). */
export const SHARE_LOADING = { title: "Shared spec", caption: (id: string) => `Loading the shared spec ${id}.` } as const;
export const SHARE_MISSING = {
  title: "No such shared spec",
  caption: (id: string) => `There is no shared spec called ${id}. Check the link, or pick an example.`,
  action: "Open the playground",
} as const;
export const SHARE_FAILED = { title: "The shared spec did not load", action: "Try again" } as const;
/** (not in COPY.md) A synced preset still loading after a client navigation. */
export const PRESET_LOADING = "Loading the example";

/** (not in COPY.md) Notes under the toolbar. */
export const unknownExampleNote = (id: string, shown: string): string => `This link asks for an example called “${id}”, which does not exist. Showing ${shown} instead.`;
export const badLinkNote = (reason: string): string => `This shared link could not be read (${reason}). Showing the first example instead.`;

/** (not in COPY.md) The widget failures, said under the editor. */
export const widgetFailure = (widget: "editor" | "graph" | "lsp" | "figure", message: string): string =>
  widget === "lsp"
    ? `Error marks in the editor are off: the checker did not start (${message}).`
    : `The ${widget === "editor" ? "editor" : widget === "figure" ? "drawing" : "state graph"} could not start: ${message}`;

/** (not in COPY.md) The example picker. */
export const PICKER = {
  title: "Pick an example",
  search: "Search examples",
  empty: "No example matches that search.",
  clear: "Clear search",
  count: (n: number): string => `${n} ${n === 1 ? "example" : "examples"}`,
} as const;

/** (not in COPY.md) The share dialog. */
export const SHARE = {
  title: "Share",
  what: '"Share" stores the spec and config on tiger-tla.dev and gives you a link. Anyone with the link can read them.',
  titleLabel: "Title",
  titleHint: "Shown on the link's preview card.",
  create: "Create link",
  creating: "Creating link",
  cancel: "Cancel",
  link: "Link",
  copy: "Copy link",
  close: "Close",
  created: { idle: "Link created.", copied: "Link created and copied.", failed: "Link created. Copying failed: select the link and copy it." },
  empty: "The spec is empty.",
  untitled: "Untitled spec",
} as const;

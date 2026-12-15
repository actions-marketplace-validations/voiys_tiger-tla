/**
 * Every visible word of the docs chrome (COPY.md "Docs index", "Shell"). DOM-free: the docs
 * page and the Worker's no-JS HTML both render from here, so no string is typed twice.
 * Strings marked "(not in COPY.md)" were written for this page and are listed in the handover
 * report for the copy owner.
 */
export const DOCS_COPY = {
  index: {
    h1: "Documentation",
    lead: "Every flag, exit code and JSON field, plus guides for running in CI, checking logs from a running system, calling the checker from a test, and setting up an editor.",
    /** (not in COPY.md) `/docs`'s meta description: under 155 characters, so no head cuts it with "…" (the lead is longer). */
    metaDescription: "Every ttla flag, exit code and JSON field, plus guides for CI, checking logs from a running system, testing with the library and editor setup.",
    catalogCaption: "All documentation pages",
    catalogHead: ["Page", "What it covers", "Kind"],
  },
  nav: {
    /** Accessible name of the sidebar and the drawer's list. */
    docs: "Docs navigation",
    /** Heading and accessible name of the table of contents. */
    onThisPage: "On this page",
    /** (not in COPY.md) Accessible name of the breadcrumb trail. */
    breadcrumb: "Breadcrumb",
    /** (not in COPY.md) First breadcrumb. Same word as the main nav item. */
    docsRoot: "Docs",
    /** (not in COPY.md) The quiet action in the breadcrumb row below 1024px that opens the docs list (a dialog), and that dialog's name. */
    menu: "All docs",
    /** (not in COPY.md) The dialog's close button. */
    closeMenu: "Close",
  },
  actions: {
    copyPage: "Copy page as Markdown",
    viewMarkdown: "View Markdown",
    /** COPY.md "Copy buttons": the success announcement. */
    copied: "Copied.",
    /** (not in COPY.md) The page text is not on screen to select, so the failure points at the Markdown view. */
    notCopied: "Not copied. Open View Markdown and copy the text from there.",
  },
  pager: {
    label: "Previous and next", // (not in COPY.md) accessible name of the pair
    previous: "Previous",
    next: "Next",
  },
  builder: {
    /** (not in COPY.md) */
    heading: "Command builder",
    intro: "Pick flags, copy the command, see its exit codes.",
    subcommand: "Subcommand",
    runMode: "Run mode",
    /** (not in COPY.md) Field labels, sentence case like "Run mode" (the command row shows the flags). */
    fields: {
      spec: "Spec",
      trace: "Trace",
      /** Check in trace mode only: what --trace also takes. */
      traceStdin: "Give - to read the trace from standard input.",
      simParams: "Simulation settings",
    },
    command: "Command",
    reset: "Reset",
    whatItDoes: "What it does",
    defaults: "Defaults: exhaustive check of every invariant and property in the `.cfg`, with deadlock checking on.",
    exitCodes: "Exit codes this command can return",
    /** (not in COPY.md) The exit-code table's fold on a phone: the codes this command can return, not all the binary's. */
    commandExitCodes: (n: number): string => `${n} exit codes this command can return`,
    exitHead: ["Code", "Name", "Meaning"],
    problems: (n: number): string => `${n} ${n === 1 ? "problem" : "problems"}, left out of the command:`,
    ignoredIn: (mode: string): string => `Not read in ${mode} mode:`,
    lspNote: (lspVersion: string): string => `No options: the editor talks LSP ${lspVersion} JSON-RPC to it over stdin and stdout.`,
    /** (not in COPY.md) A folded option group's summary on phones: its name and how many options it holds. */
    groupSummary: (name: string, n: number): string => `${name} · ${n} ${n === 1 ? "option" : "options"}`,
    groups: {
      Inputs: "Inputs",
      Search: "Search",
      Storage: "Disk and memory",
      Mode: "Mode settings",
      Coverage: "Trace coverage",
      Translation: "Translation",
      Output: "Output",
    },
  },
} as const;

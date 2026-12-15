/**
 * Every visible word of the Learn section that is not chapter data. DOM-free
 * (the Worker and the client both render from it, DESIGN.md section 6).
 *
 * From COPY.md v5 ("Learn index", "Shell", "Playground"): the index title,
 * H1, lead, table caption and heads, progress values, "Open in the
 * playground", "Previous", "Next", and the checker's loading and failure
 * sentences. Everything marked NEW is written for this rebuild and listed in
 * its report for the lead to check.
 */
export const LEARN_INDEX_COPY = {
  h1: "Learn TLA+ in eight chapters.",
  lead: "TLA+ is a small language for writing down what your app can do at each step and what must always stay true. Each chapter is one example with a bug in it. You fix the faulty step and check the same rule again. The checker runs in this page, so there is nothing to install.",
  caption: "Chapters",
  head: ["No.", "Chapter", "The system that breaks", "Minutes", "Progress"] as const,
  /** LEARN.md rule 11 (supersedes COPY.md's "In progress" / "Done"). */
  progress: { solved: "Solved", viewed: "Viewed", none: "Not started" } as const,
} as const;

export const LEARN_CHAPTER_COPY = {
  /** Breadcrumb root (the footer's link label for /learn). */
  crumbRoot: "Learn TLA+",
  /** NEW */
  crumbChapter: (index: number): string => `Chapter ${index}`,
  /** NEW */
  specHeading: "The spec",
  /** The spec panel's two tabs (BilingualSpec.ts). */
  specModes: { en: "Plain English", tla: "TLA+" },
  /** NEW. "State", the word chapter 1 teaches ("A snapshot of every value at one moment is called a state"). */
  graphHeading: "Every state the checker found",
  /** NEW: the graph cell without JavaScript. */
  graphStatic: "With JavaScript on, the checker runs in this page, draws every state this spec allows and marks the one that breaks the rule.",
  /** NEW: the example cell without JavaScript. */
  exampleStatic: "This example runs in your browser with JavaScript on.",
  /** Kept from the previous copy. */
  predictHeading: "Predict first",
  /** NEW */
  predictRight: "Right.",
  /** NEW */
  predictWrong: "Not this one.",
  /** Kept from the previous copy. */
  predictRetry: "Try again",
  /** NEW: the no-JS version of the checkpoint. */
  predictShow: "Show the answer",
  /** NEW */
  challengeHeading: "Fix it",
  /** NEW: the heading over a lesson chapter's narrative sections. */
  readThrough: "Read it through",
  /** Old Worker string, kept. */
  hint: "Hint",
  /** The challenge's two text buttons. */
  applyFix: "Apply fix",
  backToStart: "Back to the starting spec",
  /** NEW */
  runLocally: "Run it on your machine",
  /** COPY.md (home "More bugs"). */
  playground: "Open in the playground",
  /** COPY.md (docs pagination labels). */
  previous: "Previous",
  next: "Next",
  /** NEW: the pager's other end. */
  allChapters: "All chapters",
  callout: { tip: "Tip.", pitfall: "Pitfall.", note: "Note." },
} as const;

/**
 * NEW: the example's Check button (beside Reset), named after what the chapter's checker looks
 * for: a rule the config tests (`INVARIANT`, `PROPERTY`), else a state with no step left (chapter 5's
 * deadlock), else nothing to break (chapter 1: the check finds every state, the graph cell's words).
 */
export const checkLabel = (chapter: { readonly starterSpec: { readonly cfg: string; readonly checkOptions: { readonly deadlock: boolean } }; readonly slug: string }): string => {
  if (/^\s*(INVARIANTS?|PROPERTY|PROPERTIES)\b/m.test(chapter.starterSpec.cfg)) return "Check the rule";
  return chapter.slug === "05-deadlock" && chapter.starterSpec.checkOptions.deadlock ? "Check for deadlock" : "Find every state";
};

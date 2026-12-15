/**
 * The "Start here" examples: the five small specs the home page links into
 * (`/playground?preset=oversell|lease|retry|cache|crash`). Their text is the
 * generated `SPECS` (src/figures/specs.gen.ts), never a copy. Each tells its
 * story in its own words: a title and a description for the picker and the
 * toolbar, and the two sentences a result opens with (the bug happened; the
 * fixed version holds), which name no rule and give no numbers.
 *
 * DOM-free and CSS-free: the Worker may import it.
 */
import { SPECS, type SpecFile } from "../../figures/specs.gen.ts";

export type StartExampleId = "oversell" | "lease" | "retry" | "cache" | "crash";

export interface StartExample {
  readonly id: StartExampleId;
  /** Sentence case title (the picker row and the example button in the toolbar). */
  readonly title: string;
  /** One plain description (the toolbar's caption and the picker row). */
  readonly description: string;
  /** The first line of the result when the version with the bug breaks its rule: what went wrong, in the story's words. */
  readonly violatedSentence: string;
  /** The first line of the result when the fixed version passes: what now always holds, in the story's words. */
  readonly passedSentence: string;
  /**
   * The definitions the fix changes, marked in the editor after the fixed version passes (the first is
   * where the editor scrolls). At most two: the editor bundle marks one action block and one rule block.
   */
  readonly fixMarks: readonly [string] | readonly [string, string];
  readonly buggy: SpecFile;
  readonly fixed: SpecFile;
}

/** The picker group these examples sit in, ahead of the synced presets. */
export const START_GROUP = { id: "start", label: "Start here" } as const;

/** In picker order: the hero's bug first, then the home page's "More bugs" cards in their order. */
export const START_EXAMPLES: ReadonlyArray<StartExample> = [
  {
    id: "oversell",
    title: "Sold twice",
    description: "One item left, two shoppers, and both get charged.",
    violatedSentence: "Both shoppers paid for one item.",
    passedSentence: "With two shoppers and one item, only one shopper can pay.",
    fixMarks: ["Checkout", "SoldOut"],
    buggy: SPECS.oversell.buggy,
    fixed: SPECS.oversell.fixed,
  },
  {
    id: "retry",
    title: "Double charge",
    description: "The app didn't get a reply, so it tried again. The payment went through twice.",
    violatedSentence: "The app tried again, and the payment went through twice.",
    passedSentence: "However often the app tries again, the payment goes through once.",
    fixMarks: ["ServerCharges", "Send"],
    buggy: SPECS.retry.buggy,
    fixed: SPECS.retry.fixed,
  },
  {
    id: "cache",
    title: "Stale price",
    description: "The price is now $20. The shop still shows $10, because a slow request put the old price back.",
    violatedSentence: "A slow request put the old price back, and the shop shows it.",
    passedSentence: "A slow request can no longer put the old price back.",
    fixMarks: ["ReaderFills", "WriterDeletesKey"],
    buggy: SPECS.cache.buggy,
    fixed: SPECS.cache.fixed,
  },
  {
    id: "crash",
    title: "Lost transfer",
    description: "The app takes 10 from Alice's balance and crashes before adding it to Bob's. When it restarts, the money is missing.",
    violatedSentence: "The money left Alice's balance and never reached Bob's.",
    passedSentence: "Even when the app crashes halfway, the money reaches Bob's balance.",
    fixMarks: ["Debit", "Credit"],
    buggy: SPECS.crash.buggy,
    fixed: SPECS.crash.fixed,
  },
  {
    id: "lease",
    title: "Late save",
    description: "Two servers take turns saving. One freezes, its turn runs out, and its old save lands on top of a newer one.",
    violatedSentence: "An old save landed on top of a newer one.",
    passedSentence: "A late save from the frozen server is turned away.",
    fixMarks: ["Write"],
    buggy: SPECS.lease.buggy,
    fixed: SPECS.lease.fixed,
  },
];

const BY_ID = new Map<string, StartExample>(START_EXAMPLES.map((example) => [example.id, example]));

/** The Start here example with this id, or undefined (any other id is a synced preset or unknown). */
export const startExampleById = (id: string): StartExample | undefined => BY_ID.get(id);

export const isStartExampleId = (id: string): id is StartExampleId => BY_ID.has(id);

/** The URL the home page links to. */
export const startExampleHref = (id: StartExampleId): string => `/playground?preset=${id}`;

/** The first `INVARIANT` a config names (the rule an example is built to break). */
export const ruleOf = (cfg: string): string | null => {
  for (const raw of cfg.split("\n")) {
    const line = raw.replace(/\\\*.*$/, "").trim();
    const match = /^INVARIANTS?\s+([A-Za-z_][A-Za-z0-9_]*)/.exec(line);
    if (match !== null) return match[1] ?? null;
  }
  return null;
};

/** `Oversell.tla` / `Oversell.cfg`: the file names a download of this example must use. */
export const fileNames = (spec: SpecFile): { readonly tla: string; readonly cfg: string } => ({
  tla: `${spec.module}.tla`,
  cfg: `${spec.module}.cfg`,
});

/** An example as the served page and the Worker's meta show it: its words and the files the editor opens. */
export interface StaticExample {
  readonly title: string;
  readonly description: string;
  /** The MODULE name: the files are `<module>.tla` and `<module>.cfg`. */
  readonly module: string;
  readonly tla: string;
  readonly cfg: string;
}

/** A Start here example as the first frame shows it: the version with the bug. */
export const staticExampleOf = (example: StartExample): StaticExample => ({
  title: example.title,
  description: example.description,
  module: example.buggy.module,
  tla: example.buggy.tla,
  cfg: example.buggy.cfg,
});

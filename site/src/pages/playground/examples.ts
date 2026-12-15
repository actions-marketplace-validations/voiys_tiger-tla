/**
 * The "Start here" examples: the five small specs the home page links into
 * (`/playground?preset=oversell|lease|retry|cache|crash`). Their text is the
 * generated `SPECS` (src/figures/specs.gen.ts), never a copy; their words come
 * from COPY.md (the hero for `oversell`, the "More bugs" cards for the rest).
 *
 * DOM-free and CSS-free: the Worker may import it.
 */
import { SPECS, type SpecFile } from "../../figures/specs.gen.ts";

export type StartExampleId = "oversell" | "lease" | "retry" | "cache" | "crash";

export interface StartExample {
  readonly id: StartExampleId;
  /** Sentence case title (the picker row and the heading under "Playground"). */
  readonly title: string;
  /** One plain description from COPY.md. */
  readonly description: string;
  readonly buggy: SpecFile;
  readonly fixed: SpecFile;
}

/** The picker group these examples sit in, ahead of the synced presets. */
export const START_GROUP = { id: "start", label: "Start here" } as const;

/** In picker order: the hero's bug first, then the home page's "More bugs" cards in their order. */
export const START_EXAMPLES: ReadonlyArray<StartExample> = [
  {
    id: "oversell",
    title: "One item, two buyers",
    description: "One item left, two shoppers. Press Check to see how both get charged.",
    buggy: SPECS.oversell.buggy,
    fixed: SPECS.oversell.fixed,
  },
  {
    id: "retry",
    title: "Double charge",
    description: "The app didn't get a reply, so it tried again. The payment went through twice.",
    buggy: SPECS.retry.buggy,
    fixed: SPECS.retry.fixed,
  },
  {
    id: "cache",
    title: "Stale price",
    description: "The price is now $20. The shop still shows $10, because a slow request put the old price back.",
    buggy: SPECS.cache.buggy,
    fixed: SPECS.cache.fixed,
  },
  {
    id: "crash",
    title: "Lost transfer",
    description: "The app takes 10 from Alice's balance and crashes before adding it to Bob's. When it restarts, the money is missing.",
    buggy: SPECS.crash.buggy,
    fixed: SPECS.crash.fixed,
  },
  {
    id: "lease",
    title: "Late save",
    description: "Two servers take turns saving. One freezes, its turn runs out, and its old save lands on top of a newer one.",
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

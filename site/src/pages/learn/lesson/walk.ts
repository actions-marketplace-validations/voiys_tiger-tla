/**
 * The reader's way through a lesson as the component showed it, recorded at build time with the real checker
 * (gen.ts writes it into chN.gen.ts): every string is one `panelView` returned, so the Markdown twin
 * (markdown.ts) says what the page says and writes no words of its own. DOM-free, data only.
 */
import type { PanelView } from "./panel.ts";
import type { ShownLine } from "./script.ts";

/** What one view shows, as text: the strings the component renders for it. */
export interface SeenView {
  readonly counter: string;
  readonly tags: ReadonlyArray<string>;
  readonly say: string | null;
  readonly values: string;
  readonly ask: string | null;
  readonly before: ReadonlyArray<ShownLine>;
  /** The blank's prefix when the reader's blank shows, else null. */
  readonly blank: string | null;
  readonly after: ReadonlyArray<ShownLine>;
  readonly task: string | null;
  readonly note: string | null;
  readonly claims: ReadonlyArray<{ readonly tag: string; readonly text: string }>;
  readonly limits: string | null;
  readonly primary: string;
  readonly why: string | null;
  readonly picks: ReadonlyArray<string> | null;
  readonly secondary: ReadonlyArray<string>;
}

/** One press of the primary button: its label, each change of the run it played, and the words it rests on. */
export interface Press {
  readonly label: string;
  readonly changes: ReadonlyArray<SeenView>;
  readonly rest: SeenView;
}

export interface Walk {
  /** The lesson's heading. */
  readonly title: string;
  readonly start: SeenView;
  /** The presses up to the reader's question (the last one rests on the blank). */
  readonly presses: ReadonlyArray<Press>;
  /** Each candidate of "Pick a condition", and what the lesson says when it is checked. */
  readonly candidates: ReadonlyArray<{ readonly text: string; readonly outcome: SeenView }>;
  /** The worked fix typed in the blank, and the lesson's last words. */
  readonly answer: { readonly line: string; readonly rest: SeenView };
}

/** The word beside a marked spec line (the view draws it after the line). */
export const MARK_WORD: Readonly<Record<NonNullable<ShownLine["mark"]>, string | null>> = { new: "new", mine: "yours", step: null };

export const valuesText = (values: PanelView["values"]): string => values.map((part) => `${part.name} ${part.value}`).join(" · ");

export const seen = (view: PanelView): SeenView => ({
  counter: view.steps.counter,
  tags: view.say?.tags.map((tag) => tag.text) ?? [],
  say: view.say?.text ?? null,
  values: valuesText(view.values),
  ask: view.ask,
  before: view.lines?.before ?? [],
  blank: view.lines?.blank?.prefix ?? null,
  after: view.lines?.after ?? [],
  task: view.task,
  note: view.note,
  claims: view.claims.map((claim) => ({ tag: claim.tag.text, text: claim.text })),
  limits: view.limits,
  primary: view.primary.label,
  why: view.primary.why,
  picks: view.picks,
  secondary: view.secondary.map((action) => action.label),
});

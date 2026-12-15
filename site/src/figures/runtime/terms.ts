/**
 * One word, two registers (COPY: home says "snapshot", docs and learn say "state"). A figure writes the word
 * once, as a slot in its strings (`{{snapshot}}`, `{{snapshots}}`; `{{Snapshot}}` capitalised), and whatever
 * shows or speaks the string picks the set: the card (card.ts), the stepper, the manifest. DOM-free.
 * Double braces, because a figure's words may quote TLA+ sets (`{x}`).
 */
export type FigureTerms = "snapshot" | "state";
export const FIGURE_TERMS: ReadonlyArray<FigureTerms> = ["snapshot", "state"];
export const DEFAULT_TERMS: FigureTerms = "snapshot";

const SETS: Readonly<Record<FigureTerms, Readonly<Record<string, string>>>> = {
  snapshot: { snapshot: "snapshot", snapshots: "snapshots" },
  state: { snapshot: "state", snapshots: "states" },
};

const SLOT = /\{\{([A-Za-z]+)\}\}/g;

/** True when `text` has a term slot. */
export const hasTermSlots = (text: string): boolean => /\{\{[A-Za-z]+\}\}/.test(text);

/** `text` with every slot filled from `terms`. Throws on a slot no set knows. */
export function inTerms(text: string, terms: FigureTerms): string {
  const set = SETS[terms];
  if (set === undefined) throw new Error(`[figure] unknown terms ${JSON.stringify(terms)}`);
  return text.replace(SLOT, (whole, slot: string) => {
    const word = set[slot.charAt(0).toLowerCase() + slot.slice(1)];
    if (word === undefined) throw new Error(`[figure] unknown term slot ${whole} in ${JSON.stringify(text)}`);
    return slot.charAt(0) === slot.charAt(0).toUpperCase() ? word.charAt(0).toUpperCase() + word.slice(1) : word;
  });
}

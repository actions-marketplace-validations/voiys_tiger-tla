/**
 * A figure as Markdown, for the `.md` mirrors: an agent cannot look at a drawing, so a figure becomes its
 * label, title, caption and step sentences, from the figures manifest (generated from the figure's own
 * model). DOM-free, Worker-safe.
 *
 *   figureMarkdown("lease", "Fig 2")            // **Fig 2 · <title>.** <caption>, then the numbered steps
 *   figureMarkdown("oracle", null, "state")     // in the docs' words ("state", not "snapshot")
 */
import { MANIFEST } from "../../figures/manifest.gen.ts";
import { manifestOf, type FigureId } from "../../figures/parts.ts";
import type { FigureTerms } from "../../figures/runtime/terms.ts";

/** "ONE ITEM, TWO BUYERS" -> "One item, two buyers" (the manifest's titles are plate labels). */
const sentenceCase = (value: string): string => {
  const lower = value.toLowerCase().replace(/\btla\+/g, "TLA+");
  return lower.charAt(0).toUpperCase() + lower.slice(1);
};

/**
 * A figure as text: its label and title, its caption, then every step of its default run as a
 * numbered sentence (the manifest is generated from the figure's own model).
 */
export const figureMarkdown = (id: string, fig: string | null, terms: FigureTerms = "snapshot"): string => {
  if (!(id in MANIFEST)) throw new Error(`[markdown] figure "${id}" has no manifest entry`);
  // The words the page itself uses for the figure (docs say "state", home "snapshot": src/figures/parts.ts).
  const entry = manifestOf(id as FigureId, terms);
  const head = `${fig === null ? "" : `${fig} · `}${sentenceCase(entry.card.title)}.`;
  return [
    `**${head}** ${entry.card.caption}`,
    "",
    ...entry.steps.default.map((step, index) => `${index + 1}. ${step.position === undefined ? "" : `${step.position}: `}${step.spoken}`),
  ].join("\n");
};

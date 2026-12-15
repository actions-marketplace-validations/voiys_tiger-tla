/**
 * Pure helpers over DOCS_CATALOG (ordering, quadrant metadata).
 * DOM-free so it is unit-testable and safe to share with the search index.
 */
import { DOC_QUADRANTS, type DocEntry, type DocQuadrant } from "../../contracts.ts";

/** What the docs say about a quadrant: its name in the sidebar and index, and its tag on a row or a result. */
interface QuadrantMeta {
  readonly quadrant: DocQuadrant;
  readonly label: string;
  readonly short: string;
}

export const QUADRANT_META: Readonly<Record<DocQuadrant, QuadrantMeta>> = {
  tutorials: { quadrant: "tutorials", label: "Tutorials", short: "Tutorial" },
  guides: { quadrant: "guides", label: "Guides", short: "Guide" },
  reference: { quadrant: "reference", label: "Reference", short: "Reference" },
  explanation: { quadrant: "explanation", label: "Explanation", short: "Explanation" },
};

const quadrantRank = (quadrant: DocQuadrant): number => DOC_QUADRANTS.indexOf(quadrant);

/** Catalog in reading order: quadrant (tutorials, guides, reference, explanation), then `order`. */
export const orderDocs = <T extends DocEntry>(catalog: ReadonlyArray<T>): ReadonlyArray<T> =>
  [...catalog].sort(
    (a, b) => quadrantRank(a.quadrant) - quadrantRank(b.quadrant) || a.order - b.order || a.title.localeCompare(b.title),
  );

export const docsInQuadrant = <T extends DocEntry>(catalog: ReadonlyArray<T>, quadrant: DocQuadrant): ReadonlyArray<T> =>
  orderDocs(catalog).filter((doc) => doc.quadrant === quadrant);

interface Neighbours<T extends DocEntry = DocEntry> {
  readonly prev: T | undefined;
  readonly next: T | undefined;
}

export const neighboursOf = <T extends DocEntry>(catalog: ReadonlyArray<T>, doc: Pick<DocEntry, "quadrant" | "slug">): Neighbours<T> => {
  const ordered = orderDocs(catalog);
  const index = ordered.findIndex((entry) => entry.quadrant === doc.quadrant && entry.slug === doc.slug);
  if (index === -1) return { prev: undefined, next: undefined };
  return { prev: ordered[index - 1], next: ordered[index + 1] };
};

/** Raw Markdown mirror served by the Edge (a `.md` last segment, so the router does a full load). */
export const markdownHrefOf = (doc: DocEntry): string => `${doc.path}.md`;

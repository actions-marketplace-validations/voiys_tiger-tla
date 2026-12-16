/** /learn's and each chapter's head (src/head/site.ts): the course, and each chapter as a LearningResource in it. */
import { SITE_TITLES, type LearnChapterDef, type SiteRoute } from "../../contracts.ts";
import { breadcrumbList, pageHeadFor, plainHeading, publisher, SCHEMA } from "../../head/site.ts";
import type { PageHeadInput } from "../../head/pageHead.ts";
import { plainText } from "../../markdown/plainText.ts";
import { LEARN_CHAPTERS } from "./chapters/index.ts";
import { LEARN_INDEX_COPY } from "./copy.ts";

/** The learn index in one breath (design/COPY.md "Learn index"): short enough that no link preview cuts it. The page's lead is longer. */
export const LEARN_META_DESCRIPTION =
  "Eight chapters, each a small system with a bug in it. You fix the faulty step and check the same rule again. The checker runs in the page: nothing to install.";

const chapterLabel = (chapter: LearnChapterDef): string => `Chapter ${chapter.index}: ${chapter.title}`;

const course = (origin: string) => ({
  "@context": SCHEMA,
  "@type": "Course",
  name: plainHeading(LEARN_INDEX_COPY.h1),
  description: LEARN_META_DESCRIPTION,
  url: `${origin}/learn`,
  provider: publisher(origin),
  isAccessibleForFree: true,
  inLanguage: "en",
  educationalLevel: "Beginner",
  teaches: "TLA+ specification and model checking",
  hasPart: LEARN_CHAPTERS.map((chapter) => ({
    "@type": "LearningResource",
    position: chapter.index,
    name: chapterLabel(chapter),
    url: `${origin}/learn/${chapter.slug}`,
  })),
});

export const learnHead = (route: Extract<SiteRoute, { _tag: "LearnIndex" | "LearnChapter" }>, origin: string): PageHeadInput => {
  if (route._tag === "LearnIndex") {
    return pageHeadFor(route, origin, {
      title: SITE_TITLES.learnIndex,
      description: LEARN_META_DESCRIPTION,
      ogImagePath: "/og/page/learn.png",
      jsonLd: course(origin),
      breadcrumbJsonLd: breadcrumbList(origin, [
        ["tiger-tla", "/"],
        ["Learn TLA+", "/learn"],
      ]),
    });
  }
  const chapter = LEARN_CHAPTERS.find((candidate) => candidate.slug === route.slug);
  // The route grammar only accepts the eight slugs; a slug without chapter data is a build bug.
  if (chapter === undefined) throw new Error(`[learn] no chapter data for ${route.slug}`);
  const path = `/learn/${chapter.slug}`;
  return pageHeadFor(route, origin, {
    title: SITE_TITLES.chapter(chapter.title),
    description: plainText(chapter.description),
    ogType: "article",
    ogImagePath: `/og/page/learn-${route.slug}.png`,
    jsonLd: {
      "@context": SCHEMA,
      "@type": "LearningResource",
      name: chapterLabel(chapter),
      url: `${origin}${path}`,
      learningResourceType: "Interactive tutorial",
      inLanguage: "en",
      isAccessibleForFree: true,
      description: plainText(chapter.description),
      timeRequired: `PT${chapter.estimatedMinutes}M`,
      teaches: chapter.conceptsIntroduced,
      position: chapter.index,
      isPartOf: { "@type": "Course", name: plainHeading(LEARN_INDEX_COPY.h1), url: `${origin}/learn`, provider: publisher(origin) },
    },
    breadcrumbJsonLd: breadcrumbList(origin, [
      ["tiger-tla", "/"],
      ["Learn TLA+", "/learn"],
      [chapterLabel(chapter), path],
    ]),
  });
};

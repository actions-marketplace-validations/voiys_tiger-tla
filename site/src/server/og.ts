/**
 * Edge OG PNG cards, 1200x630, rendered in workerd by `@cf-wasm/og/workerd`
 * (Satori + resvg wasm, both imported statically).
 *
 *   /og/page/<slug>.png   home | learn | docs | playground | downloads
 *                         learn-<chapter>          (closed LEARN_CHAPTER_SLUGS set)
 *                         docs-<quadrant>-<slug>   (must exist in DOCS_CATALOG)
 *   /og/p/<id>.png        a share that exists in SHARES_KV
 *   /og/preset/<id>.png   a Start here example id, or a synced preset id (loadPresetCatalog)
 *
 * Anything else under /og/ is a plain-text 404.
 *
 * The look is the site's (DESIGN.md): an instrument drawing sheet on paper, ink rules, the wordmark
 * and the favicon's mark in the top bar, the section as a mono label, the page's own title in IBM
 * Plex Sans and code in IBM Plex Mono on the panel ground. Red means violated, so no card has any.
 * Every word comes from the page's copy module or its data; no benchmark numeral on any card. A card's
 * sentence is the page's written short description (the text its head carries), set whole: the type
 * size follows its length and nothing is cut with "…". A flag (`-store`, `--trace`) is one unbreakable
 * token, so no line of a card starts or ends inside one.
 *
 * No network, ever: the Plex fonts are bundled inside the Worker (`src/assets/fonts`), and
 * `loadAdditionalAsset` is pinned to a no-op so Satori never fetches fonts or emoji. Every string is
 * folded to the glyphs every font draws via `toCardText`.
 */
import { ImageResponse } from "@cf-wasm/og/workerd";

import { OG_FONT_FAMILY, OG_FONTS } from "../assets/fonts/index.ts";
import { DOCS_CATALOG } from "../content/docs/index.ts";
import { CLAIMS } from "../facts.ts";
import {
  DOC_QUADRANTS,
  LEARN_CHAPTER_SLUGS,
  SHARE_LIMITS,
  type DocEntry,
  type HandleOgRequest,
  type LearnChapterDef,
  type LearnChapterSlug,
  type OgCardSpec,
  type ShareRecord,
} from "../contracts.ts";
import { QUADRANT_META } from "../pages/docs/catalog.ts";
import { DOCS_COPY } from "../pages/docs/copy.ts";
import { DOWNLOADS, DOWNLOADS_PATH } from "../pages/downloads/copy.ts";
import { LEARN_CHAPTERS } from "../pages/learn/chapters/index.ts";
import { LEARN_CHAPTER_COPY, LEARN_INDEX_COPY } from "../pages/learn/copy.ts";
import { LEARN_META_DESCRIPTION } from "../pages/learn/head.ts";
import { EXAMPLE_PREFIX, PLAYGROUND_SUMMARY, SHARE_SUMMARY } from "../pages/playground/copy.ts";
import { START_EXAMPLES, startExampleById } from "../pages/playground/examples.ts";
import { moduleName } from "../pages/playground/model.ts";
import { loadPresetCatalog } from "../content/agent/presets.ts";
import { PRIMARY_NAV } from "../components/shell/nav.ts";
import { plainText } from "../markdown/plainText.ts";
import { getShareRecord } from "./share.ts";

// ----------------------------------------------------------------------------
// Satori element helpers
// ----------------------------------------------------------------------------

type OgChild = OgNode | string;

/** Structural Satori element (matches @cf-wasm/satori's VNode). */
interface OgNode {
  readonly type: string;
  readonly props: Readonly<Record<string, unknown>>;
}

type Style = Readonly<Record<string, string | number>>;

const div = (style: Style, children?: OgChild | ReadonlyArray<OgChild>): OgNode => ({
  type: "div",
  props: children === undefined ? { style } : { style, children },
});

// ----------------------------------------------------------------------------
// Palette + geometry (DESIGN.md section 2, light theme): one paper, one ink, one panel, the muted
// tone for elaboration, the syntax colours for code. The sheet: two ink rules down the frame edges,
// a ruled top bar, the title, and a code panel on the right for cards that show a spec.
// ----------------------------------------------------------------------------

const PAPER = "#fcfbf8";
const PANEL = "#f4f2ed";
const INK = "#171612";
const MUTED = "#504d45";
const SYN_KEYWORD = "#1d4f9c";
const SYN_STRING = "#1a6b3f";
const SYN_NUMBER = "#8a4b12";

const WIDTH = 1200;
const HEIGHT = 630;
/** The frame's two ink rules sit this far in from the card's edges. */
const FRAME_INSET = 40;
const FRAME_W = WIDTH - FRAME_INSET * 2;
const BAR_H = 88;
const BODY_H = HEIGHT - BAR_H;
const CELL_PAD = 48;
const CODE_W = 520;
const CODE_PAD_X = 32;
const CODE_PAD_Y = 40;
const MARK = 28;

// ----------------------------------------------------------------------------
// Text folding (DESIGN_SPEC §1.4 rule 4 + font coverage in assets/fonts/README)
// ----------------------------------------------------------------------------

/** TLA+ / typographic Unicode -> ASCII spellings every bundled font can draw. */
const ASCII_FOLDS: ReadonlyArray<readonly [RegExp, string]> = [
  [/∧/g, "/\\"],
  [/∨/g, "\\/"],
  [/¬/g, "~"],
  [/∈/g, "\\in"],
  [/∉/g, "\\notin"],
  [/∀/g, "\\A"],
  [/∃/g, "\\E"],
  [/∪/g, "\\cup"],
  [/∩/g, "\\cap"],
  [/⊆/g, "\\subseteq"],
  [/⊂/g, "\\subset"],
  [/≠/g, "#"],
  [/≤/g, "<="],
  [/≥/g, ">="],
  [/≡/g, "<=>"],
  [/[⇒⟹]/g, "=>"],
  [/[⇔⟺]/g, "<=>"],
  [/[→⟶]/g, "->"],
  [/[←⟵]/g, "<-"],
  [/[↔⇄⟷]/g, "<->"],
  [/↦/g, "|->"],
  [/[′’‘‛]/g, "'"],
  [/[“”„]/g, '"'],
  [/[‐‑‒]/g, "-"],
  [/\t/g, "  "],
];

/**
 * Everything both Plex families draw that the cards need: printable ASCII,
 * Latin-1 and a few punctuation marks (– — … • ×). Kept narrow on purpose so
 * no glyph ever falls through to @cf-wasm/og's network font loader.
 */
const UNSUPPORTED = /[^\u0020-\u007e\u00a0-\u00ff\u2013\u2014\u2022\u2026]/gu;

/** Soft hyphens are invisible in text but Satori can draw them; drop them. */
const SOFT_HYPHEN = /\u00ad/g;

/** Strips control chars and folds Unicode to the bundled glyph set; never shortens. Uppercase BEFORE calling this (`ÿ`.toUpperCase() is `Ÿ` U+0178, outside the subset). */
const foldCardText = (value: string): string => {
  let text = value.normalize("NFC");
  for (const [pattern, replacement] of ASCII_FOLDS) text = text.replace(pattern, replacement);
  return text
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, " ")
    .replace(SOFT_HYPHEN, "")
    .replace(UNSUPPORTED, "")
    .replace(/\s+/g, " ")
    .trim();
};

/** `foldCardText`, clamped to `max` with "…" (a label, or a title a reader typed; page text is set whole). */
export const toCardText = (value: string, max: number): string => {
  const text = foldCardText(value);
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
};

/** A word that is a flag: it starts with a dash (past any opening quote or bracket) or holds `--`. */
export const isFlagToken = (word: string): boolean => word.replace(/^["'([]+/, "").startsWith("-") || word.includes("--");

const TITLE_MAX = 90;

// ----------------------------------------------------------------------------
// Code preview: adaptive type size, comment-free, never ends on a dangling `X ==`
// ----------------------------------------------------------------------------

interface CodeTier {
  /** Most code (non-blank) lines this size can hold. */
  readonly maxLines: number;
  readonly fontSize: number;
  /** Most characters per line at this size (Plex Mono advance = 0.6em, 456px wide). */
  readonly chars: number;
}

/** Plex Mono advances 0.6em; the panel's text column is CODE_W - 2 * CODE_PAD_X = 456px wide. */
const CODE_TIERS: ReadonlyArray<CodeTier> = [
  { maxLines: 7, fontSize: 24, chars: 31 },
  { maxLines: 9, fontSize: 21, chars: 36 },
  { maxLines: 11, fontSize: 19, chars: 40 },
];
/** Only reached when a line is too long for its tier: shrink rather than cut code. */
const CODE_OVERFLOW_TIER: CodeTier = { maxLines: 11, fontSize: 17, chars: 44 };
const SNIPPET_MAX_LINES = CODE_OVERFLOW_TIER.maxLines;
/** A truncated preview backs up to the last blank line if at least this much code stays. */
const SNIPPET_MIN_PARAGRAPH_LINES = 4;

const codeTierFor = (lines: ReadonlyArray<string>): CodeTier => {
  let count = 0;
  let longest = 0;
  for (const line of lines) {
    if (line !== "") count += 1;
    if (line.length > longest) longest = line.length;
  }
  for (const tier of CODE_TIERS) if (count <= tier.maxLines && longest <= tier.chars) return tier;
  return CODE_OVERFLOW_TIER;
};

/** Same folding as `toCardText` for one code line, but indentation is kept (Satori `whiteSpace: pre`). */
const foldCodeLine = (value: string): string => {
  let text = value.normalize("NFC");
  for (const [pattern, replacement] of ASCII_FOLDS) text = text.replace(pattern, replacement);
  return text.replace(/[\u0000-\u001f\u007f-\u009f]/g, " ").replace(SOFT_HYPHEN, "").replace(UNSUPPORTED, "").trimEnd();
};

/** Drops a trailing `\* comment` (outside a string literal). */
const stripLineComment = (line: string): string => {
  let inString = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (inString) {
      if (ch === "\\") i += 1;
      else if (ch === '"') inString = false;
    } else if (ch === '"') {
      inString = true;
    } else if (ch === "\\" && line[i + 1] === "*") {
      return line.slice(0, i).trimEnd();
    }
  }
  return line;
};

const clampCodeLine = (line: string, max: number): string => (line.length > max ? `${line.slice(0, max - 1)}…` : line);

/**
 * Up to 11 code lines of a TLA+ source for the card. `\*` comments and the
 * `====` terminator are dropped, runs of blank lines collapse to one `""`
 * entry (drawn as a small gap, not a line), and the preview never ends on a
 * bare `Name ==` header. Lines are clamped to the width of the type size that
 * `codeTierFor` picks for the result.
 */
export const snippetLines = (source: string): ReadonlyArray<string> => {
  const out: Array<string> = [];
  let codeLines = 0;
  let pendingBlank = false;
  let truncated = false;
  /** `out.length` / code-line count just before the most recent blank gap. */
  let paragraphEnd = 0;
  let paragraphEndCodeLines = 0;
  for (const raw of source.split(/\r?\n/)) {
    if (/^\s*={4,}\s*$/.test(raw)) continue;
    if (/^\s*\\\*/.test(raw)) continue;
    const line = stripLineComment(foldCodeLine(raw));
    if (line.trim() === "") {
      pendingBlank = out.length > 0;
      continue;
    }
    if (codeLines >= SNIPPET_MAX_LINES) {
      truncated = true;
      // The cut fell exactly on a paragraph boundary: nothing dangles.
      if (pendingBlank) paragraphEnd = 0;
      break;
    }
    if (pendingBlank) {
      paragraphEnd = out.length;
      paragraphEndCodeLines = codeLines;
      out.push("");
      pendingBlank = false;
    }
    out.push(line);
    codeLines += 1;
  }
  if (truncated && paragraphEnd > 0 && paragraphEndCodeLines >= SNIPPET_MIN_PARAGRAPH_LINES) out.length = paragraphEnd;
  while (out.length > 0) {
    const last = out[out.length - 1] ?? "";
    if (last !== "" && !/==\s*$/.test(last)) break;
    out.pop();
  }
  const tier = codeTierFor(out);
  return out.map((line) => clampCodeLine(line, tier.chars));
};

// ----------------------------------------------------------------------------
// TLA+ tokens: the site's code colours, muted (keywords, strings, numbers; everything else ink)
// ----------------------------------------------------------------------------

interface CodeToken {
  readonly text: string;
  readonly color: string;
}

const TLA_KEYWORDS = new Set([
  "MODULE",
  "EXTENDS",
  "VARIABLES",
  "VARIABLE",
  "CONSTANT",
  "CONSTANTS",
  "IF",
  "THEN",
  "ELSE",
  "UNCHANGED",
  "IN",
  "LET",
  "CASE",
  "OTHER",
  "TRUE",
  "FALSE",
  "INVARIANT",
  "INIT",
  "NEXT",
  "EXCEPT",
]);

const TLA_TOKEN_RE =
  /\\\*.*|"(?:[^"\\]|\\.)*"?|-{4,}|==|\/\\|\\\/|<=>|=>|<=|>=|\|->|->|<-|[A-Za-z_][A-Za-z0-9_]*'?|\d+|\s+|[^\s"A-Za-z0-9_\\/-]+|./g;

const tokenizeTlaLine = (line: string): ReadonlyArray<CodeToken> => {
  const tokens: Array<CodeToken> = [];
  const push = (text: string, color: string): void => {
    const previous = tokens[tokens.length - 1];
    // Merge runs of the same colour (whitespace joins whatever precedes it).
    if (previous !== undefined && (previous.color === color || text.trim() === "")) {
      tokens[tokens.length - 1] = { ...previous, text: previous.text + text };
    } else {
      tokens.push({ text, color });
    }
  };
  for (const match of line.matchAll(TLA_TOKEN_RE)) {
    const text = match[0];
    if (text.startsWith('"')) push(text, SYN_STRING);
    else if (/^\d+$/.test(text)) push(text, SYN_NUMBER);
    else if (TLA_KEYWORDS.has(text)) push(text, SYN_KEYWORD);
    else push(text, INK);
  }
  return tokens;
};

// ----------------------------------------------------------------------------
// The sheet
// ----------------------------------------------------------------------------

/** The favicon's mark: an ink square with a paper bar across its middle (src/assets/brand/favicon.svg). */
const brandMark = (): OgNode =>
  div({ display: "flex", alignItems: "center", width: `${MARK}px`, height: `${MARK}px`, backgroundColor: INK, flexShrink: 0 }, [
    div({ display: "flex", width: "100%", height: `${Math.round(MARK / 8)}px`, marginLeft: `${MARK / 4}px`, marginRight: `${MARK / 4}px`, backgroundColor: PAPER }),
  ]);

/** The top bar: the mark and the wordmark left, the section as a mono label right, an ink rule under it. */
const topBar = (eyebrow: string): OgNode =>
  div(
    {
      display: "flex",
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      width: "100%",
      height: `${BAR_H}px`,
      padding: `0 ${CELL_PAD}px`,
      borderBottom: `1px solid ${INK}`,
      flexShrink: 0,
    },
    [
      div({ display: "flex", flexDirection: "row", alignItems: "center" }, [
        brandMark(),
        div({ display: "flex", marginLeft: "16px", fontFamily: OG_FONT_FAMILY.mono, fontWeight: 500, fontSize: "30px", color: INK }, WORDMARK),
      ]),
      eyebrow === ""
        ? div({ display: "flex" })
        : div({ display: "flex", fontFamily: OG_FONT_FAMILY.mono, fontWeight: 500, fontSize: "18px", letterSpacing: "0.06em", color: MUTED }, eyebrow),
    ],
  );

/** Paper with the two frame rules running the full height. */
const sheet = (children: ReadonlyArray<OgNode>): OgNode =>
  div(
    {
      display: "flex",
      flexDirection: "row",
      justifyContent: "center",
      width: `${WIDTH}px`,
      height: `${HEIGHT}px`,
      backgroundColor: PAPER,
      fontFamily: OG_FONT_FAMILY.sans,
      color: INK,
    },
    [
      div(
        {
          display: "flex",
          flexDirection: "column",
          width: `${FRAME_W}px`,
          height: `${HEIGHT}px`,
          borderLeft: `1px solid ${INK}`,
          borderRight: `1px solid ${INK}`,
          flexShrink: 0,
        },
        children,
      ),
    ],
  );

/** Plex Sans sets about half an em per character; the fit estimates round up a little. */
const SANS_EM = 0.54;
/** The gap a space leaves between words that are set as separate boxes (Plex Sans space advance). */
const SPACE_EM = 0.26;
const TITLE_LEADING = 1.08;
const SUBTITLE_LEADING = 1.36;
const SUBTITLE_GAP = 28;
/** Subtitle type sizes, largest first: the first that fits under the title is used. */
const SUBTITLE_SIZES: ReadonlyArray<number> = [27, 25, 23, 21];

const estimateLines = (text: string, size: number, width: number): number => Math.max(1, Math.ceil((text.length * SANS_EM * size) / width));

/**
 * A run of text as one block. Satori breaks a line after a dash, which splits `-store` and `--trace`,
 * so a run with a flag in it is laid out word by word (a wrapping row of unbreakable boxes); any other
 * run is one text node that Satori wraps itself.
 */
const textRun = (style: Style, text: string, size: number): OgNode => {
  const words = text.split(" ");
  if (!words.some(isFlagToken)) return div({ ...style, display: "block" }, text);
  return div(
    { ...style, display: "flex", flexDirection: "row", flexWrap: "wrap" },
    words.map((word) => div({ display: "flex", whiteSpace: "nowrap", marginRight: `${Math.round(size * SPACE_EM * 100) / 100}px` }, word)),
  );
};

/** The largest subtitle size whose estimated lines fit in the cell under the title; the smallest when none does. */
const subtitleSizeFor = (subtitle: string, roomPx: number, innerWidth: number): number =>
  SUBTITLE_SIZES.find((size) => estimateLines(subtitle, size, innerWidth) * size * SUBTITLE_LEADING <= roomPx) ?? SUBTITLE_SIZES[SUBTITLE_SIZES.length - 1] ?? 21;

/** Title (sans 400, tight) and its muted lines, set from the top of the body cell; the subtitle's size follows its length. */
const textCell = (lines: ReadonlyArray<{ readonly text: string; readonly tone: "ink" | "muted"; readonly size: number }>, subtitle: string, width: number): OgNode => {
  const innerWidth = width - CELL_PAD * 2;
  const linesHeight = lines.reduce((sum, line) => sum + estimateLines(line.text, line.size, innerWidth) * line.size * TITLE_LEADING, 0);
  const subtitleSize = subtitle === "" ? 0 : subtitleSizeFor(subtitle, BODY_H - CELL_PAD * 2 - linesHeight - SUBTITLE_GAP, innerWidth);
  return div(
    {
      display: "flex",
      flexDirection: "column",
      justifyContent: "flex-end",
      width: `${width}px`,
      height: `${BODY_H}px`,
      padding: `${CELL_PAD}px`,
      flexShrink: 0,
      overflow: "hidden",
    },
    [
      ...lines.map((line) =>
        textRun(
          {
            width: "100%",
            fontWeight: 400,
            fontSize: `${line.size}px`,
            lineHeight: TITLE_LEADING,
            letterSpacing: "-0.02em",
            color: line.tone === "ink" ? INK : MUTED,
          },
          line.text,
          line.size,
        ),
      ),
      ...(subtitle === ""
        ? []
        : [textRun({ width: "100%", marginTop: `${SUBTITLE_GAP}px`, fontWeight: 400, fontSize: `${subtitleSize}px`, lineHeight: SUBTITLE_LEADING, color: MUTED }, subtitle, subtitleSize)]),
    ],
  );
};

/** TLA+ on the panel ground, a 1px ink rule on its left: no title bar, no line numbers. */
const codePanel = (lines: ReadonlyArray<string>): OgNode => {
  const tier = codeTierFor(lines);
  return div(
    {
      display: "flex",
      flexDirection: "column",
      justifyContent: "center",
      width: `${CODE_W}px`,
      height: `${BODY_H}px`,
      padding: `${CODE_PAD_Y}px ${CODE_PAD_X}px`,
      backgroundColor: PANEL,
      borderLeft: `1px solid ${INK}`,
      fontFamily: OG_FONT_FAMILY.mono,
      fontWeight: 400,
      fontSize: `${tier.fontSize}px`,
      lineHeight: 1.5,
      color: INK,
      flexShrink: 0,
      overflow: "hidden",
    },
    lines.map((line) =>
      line === ""
        ? div({ display: "flex", width: "100%", height: "12px", flexShrink: 0 })
        : div(
            { display: "flex", flexDirection: "row", flexWrap: "nowrap", width: "100%", flexShrink: 0, overflow: "hidden" },
            tokenizeTlaLine(line).map((token) => div({ display: "flex", flexShrink: 0, whiteSpace: "pre", color: token.color }, token.text)),
          ),
    ),
  );
};

// ----------------------------------------------------------------------------
// Cards
// ----------------------------------------------------------------------------

const WORDMARK = "tiger-tla";

/** Title size by length, for the space the card leaves it (with or without a code panel). */
const titleSize = (title: string, withCode: boolean): number => {
  const n = title.length;
  if (withCode) return n <= 18 ? 60 : n <= 36 ? 50 : n <= 60 ? 42 : 34;
  return n <= 24 ? 72 : n <= 44 ? 62 : 52;
};

const cardElement = (card: OgCardSpec): OgNode => {
  const eyebrow = toCardText(card.eyebrow.toUpperCase(), 40);
  if (card.kind === "landing") {
    // The headline and its muted second line, as the home page's H1 sets them.
    return sheet([
      topBar(eyebrow),
      textCell(
        [
          { text: toCardText(card.title, TITLE_MAX), tone: "ink", size: 80 },
          { text: foldCardText(card.subtitle), tone: "muted", size: 80 },
        ],
        "",
        FRAME_W - 2,
      ),
    ]);
  }
  const title = toCardText(card.title, TITLE_MAX) || "Untitled";
  const subtitle = foldCardText(card.subtitle);
  const code = card.codePreviewLines !== undefined && card.codePreviewLines.length > 0 ? card.codePreviewLines : null;
  const textWidth = code === null ? FRAME_W - 2 : FRAME_W - 2 - CODE_W;
  return sheet([
    topBar(eyebrow),
    div({ display: "flex", flexDirection: "row", width: "100%", height: `${BODY_H}px` }, [
      textCell([{ text: title, tone: "ink", size: titleSize(title, code !== null) }], subtitle, textWidth),
      ...(code === null ? [] : [codePanel(code)]),
    ]),
  ]);
};

/** Exposed for tests: the Satori element tree for a card. */
export const buildOgElement = cardElement;

/** A 1×1 transparent SVG, handed to Satori instead of a fetched Twemoji. */
const BLANK_EMOJI = "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIxIiBoZWlnaHQ9IjEiLz4=";

const renderCard = (card: OgCardSpec, cacheControl: string): Promise<Response> =>
  ImageResponse.async(cardElement(card), {
    width: WIDTH,
    height: HEIGHT,
    fonts: [...OG_FONTS],
    // Never let @cf-wasm/og fetch fonts or emoji from the network (it does so
    // when this returns undefined). toCardText already removes such glyphs.
    loadAdditionalAsset: (languageCode) => (languageCode === "emoji" ? BLANK_EMOJI : []),
    headers: {
      "cache-control": cacheControl,
      "x-content-type-options": "nosniff",
    },
  });

// ----------------------------------------------------------------------------
// Card catalog: every word from the page's own copy module or its data
// ----------------------------------------------------------------------------

const humanizeSlug = (slug: string): string => {
  const text = slug.replace(/^\d+-/, "").split("-").filter((word) => word !== "").join(" ");
  return text.charAt(0).toUpperCase() + text.slice(1);
};

const findChapter = (slug: LearnChapterSlug): LearnChapterDef | undefined =>
  LEARN_CHAPTERS.find((chapter) => chapter.slug === slug);

/** `docs-<quadrant>-<slug>` -> the catalog entry (quadrant names contain no dash). */
const findDocForCard = (rest: string): DocEntry | undefined => {
  for (const quadrant of DOC_QUADRANTS) {
    const prefix = `${quadrant}-`;
    if (rest.startsWith(prefix)) {
      const slug = rest.slice(prefix.length);
      return DOCS_CATALOG.find((doc) => doc.quadrant === quadrant && doc.slug === slug);
    }
  }
  return undefined;
};

interface PageCard {
  readonly card: OgCardSpec;
  readonly path: string;
}

/** The section label in the card's top bar: the main navigation's own word for the section. */
const navLabel = (href: string): string => {
  const item = PRIMARY_NAV.find((entry) => entry.href === href);
  if (item === undefined) throw new Error(`[og] no main navigation item for ${href}`);
  return item.label;
};

const DEFAULT_EXAMPLE = START_EXAMPLES[0];

/**
 * A spec's own title when the card's fonts can draw it; otherwise the spec's MODULE name (an
 * identifier, always drawable); with neither, the title as given (the sheet then says "Untitled").
 */
const titleOrModule = (title: string, tla: string): string => (toCardText(title, TITLE_MAX) !== "" ? title : (moduleName(tla) ?? title));

/** The one playground card with a title and a code panel: a share and a preset differ only in words. */
const specCard = (kind: "share" | "playground", card: { readonly eyebrow: string; readonly title: string; readonly subtitle: string }, tla: string): OgCardSpec => {
  const lines = snippetLines(tla);
  return { kind, ...card, ...(lines.length > 0 ? { codePreviewLines: lines } : {}) };
};

export const pageCardFor = (slug: string): PageCard | null => {
  switch (slug) {
    case "home":
      // No section label: the wordmark is in the bar and the title already says what this is.
      return { path: "/", card: { kind: "landing", eyebrow: "", title: CLAIMS.headline, subtitle: CLAIMS.subhead } };
    case "learn":
      return { path: "/learn", card: { kind: "learn", eyebrow: navLabel("/learn"), title: LEARN_INDEX_COPY.h1, subtitle: LEARN_META_DESCRIPTION } };
    case "docs":
      return { path: "/docs", card: { kind: "docs", eyebrow: navLabel("/docs"), title: DOCS_COPY.index.h1, subtitle: DOCS_COPY.index.lead } };
    case "playground": {
      if (DEFAULT_EXAMPLE === undefined) throw new Error("[og] the playground has no Start here example");
      // The playground's own card; the code is only the editor's first view.
      const lines = snippetLines(DEFAULT_EXAMPLE.buggy.tla);
      return {
        path: "/playground",
        card: {
          kind: "playground",
          eyebrow: navLabel("/playground"),
          title: navLabel("/playground"),
          subtitle: PLAYGROUND_SUMMARY,
          ...(lines.length > 0 ? { codePreviewLines: lines } : {}),
        },
      };
    }
    case "downloads":
      return { path: DOWNLOADS_PATH, card: { kind: "downloads", eyebrow: navLabel(DOWNLOADS_PATH), title: DOWNLOADS.h1, subtitle: DOWNLOADS.metaDescription } };
  }

  if (slug.startsWith("learn-")) {
    const chapterSlug = slug.slice("learn-".length);
    const known = LEARN_CHAPTER_SLUGS.find((candidate) => candidate === chapterSlug);
    if (known === undefined) return null;
    const chapter = findChapter(known);
    const tla = chapter?.starterSpec.lines.map((line) => line.tla).join("\n") ?? "";
    const lines = snippetLines(tla);
    return {
      path: `/learn/${known}`,
      card: {
        kind: "chapter",
        eyebrow: `${navLabel("/learn")} · ${chapter === undefined ? humanizeSlug(known) : LEARN_CHAPTER_COPY.crumbChapter(chapter.index)}`,
        title: chapter?.title ?? humanizeSlug(known),
        subtitle: chapter === undefined ? "" : plainText(chapter.description),
        ...(lines.length > 0 ? { codePreviewLines: lines } : {}),
      },
    };
  }

  if (slug.startsWith("docs-")) {
    const doc = findDocForCard(slug.slice("docs-".length));
    if (doc === undefined) return null;
    return {
      path: doc.path,
      card: { kind: "docs", eyebrow: `${navLabel("/docs")} · ${QUADRANT_META[doc.quadrant].label}`, title: doc.title, subtitle: plainText(doc.description) },
    };
  }

  return null;
};

/**
 * A share card. ShareRecord (contracts.ts §4) stores the spec and flags but
 * never invents a verdict or badge.
 */
export const shareCardFor = (record: ShareRecord): PageCard => {
  return {
    path: `/p/${record.id}`,
    card: specCard("share", { eyebrow: navLabel("/playground"), title: titleOrModule(record.title, record.spec), subtitle: SHARE_SUMMARY }, record.spec),
  };
};

/** A playground example's card: a Start here example (its title, its buggy spec) or a synced preset (its name, its spec); null for any other id. */
export const presetCardFor = (id: string, presets: ReadonlyArray<{ readonly id: string; readonly name: string; readonly note: string; readonly tla: string }>): PageCard | null => {
  const eyebrow = `${navLabel("/playground")} · ${EXAMPLE_PREFIX.replace(/:\s*$/, "")}`;
  const start = startExampleById(id);
  if (start !== undefined) {
    return { path: `/playground?preset=${id}`, card: specCard("playground", { eyebrow, title: titleOrModule(start.title, start.buggy.tla), subtitle: start.description }, start.buggy.tla) };
  }
  const preset = presets.find((candidate) => candidate.id === id);
  if (preset === undefined) return null;
  return { path: `/playground?preset=${id}`, card: specCard("playground", { eyebrow, title: titleOrModule(preset.name, preset.tla), subtitle: preset.note }, preset.tla) };
};

// ----------------------------------------------------------------------------
// Handler
// ----------------------------------------------------------------------------

const PAGE_CACHE = "public, max-age=3600, s-maxage=86400";
/** Share content is immutable per id (content-addressed); a preset card takes the same headers. */
const SHARE_CACHE = "public, max-age=31536000, immutable";

const notFound = (): Response =>
  new Response("OG image not found\n", {
    status: 404,
    headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" },
  });

export const handleOgRequest: HandleOgRequest = async (edge) => {
  const path = edge.url.pathname;

  const pageMatch = /^\/og\/page\/([a-z0-9-]+)\.png$/.exec(path);
  if (pageMatch !== null) {
    const page = pageCardFor(pageMatch[1] ?? "");
    if (page === null) return notFound();
    return renderCard(page.card, PAGE_CACHE);
  }

  const shareMatch = /^\/og\/p\/([^/]+)\.png$/.exec(path);
  if (shareMatch !== null) {
    const id = shareMatch[1] ?? "";
    if (!SHARE_LIMITS.ID_PATTERN.test(id)) return notFound();
    const record = await getShareRecord(edge.env, id);
    if (record === null) return notFound();
    const share = shareCardFor(record);
    return renderCard(share.card, SHARE_CACHE);
  }

  const presetMatch = /^\/og\/preset\/([A-Za-z0-9_-]{1,64})\.png$/.exec(path);
  if (presetMatch !== null) {
    const id = presetMatch[1] ?? "";
    // A Start here id needs no catalog; any other id is looked up in the synced presets.
    const preset = presetCardFor(id, startExampleById(id) === undefined ? (await loadPresetCatalog(edge.env, edge.url.href)).presets : []);
    if (preset === null) return notFound();
    // A preset changes with a deploy (its URL does not): cached as a page card, not forever as a share.
    return renderCard(preset.card, PAGE_CACHE);
  }

  return notFound();
};

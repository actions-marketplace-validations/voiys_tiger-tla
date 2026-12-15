/**
 * Rules from the shell, accessibility and design review, held in tokens.css (and docs.css): deep links
 * stop short of the top, phone tab rows wrap, forced colours keep every state, nothing scrolls the
 * page sideways, a command wraps only between its units, the docs head has one rule. The browser proof is a separate
 * run; these keep the rules from silently going away.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";

const CSS = readFileSync(path.join(import.meta.dir, "../../tokens.css"), "utf8");
const DOCS_CSS = readFileSync(path.join(import.meta.dir, "../../pages/docs/docs.css"), "utf8");

/** The body of the first `@media <query> {` block whose text contains `marker`. */
const mediaBlock = (query: string, marker: string): string => {
  let from = 0;
  for (;;) {
    const start = CSS.indexOf(`@media ${query} {`, from);
    if (start === -1) throw new Error(`tokens.css has no "@media ${query}" block containing ${marker}`);
    let depth = 0;
    let end = start;
    for (let i = CSS.indexOf("{", start); i < CSS.length; i++) {
      if (CSS[i] === "{") depth++;
      else if (CSS[i] === "}" && --depth === 0) {
        end = i;
        break;
      }
    }
    const body = CSS.slice(start, end + 1);
    if (body.includes(marker)) return body;
    from = end + 1;
  }
};

/** The declarations of the rule `selector {` inside `css`. */
const rule = (css: string, selector: string): string => {
  const start = css.indexOf(`${selector} {`);
  if (start === -1) throw new Error(`no "${selector} {" rule`);
  return css.slice(css.indexOf("{", start) + 1, css.indexOf("}", start));
};

describe("tokens.css, shell", () => {
  test("a heading or an anchor target a link scrolls to keeps a margin from the spacing scale above it", () => {
    expect(CSS).toMatch(/h1, h2, h3, h4, h5, h6, :target \{ scroll-margin-top: var\(--s\d\); \}/);
  });

  test("below 640 a tab row wraps, so every tab shows and takes a tap (no tab off-screen)", () => {
    const phone = /@media \(max-width: 639px\) \{\s*\.ui-tablist \{ flex-wrap: wrap; \}/.exec(CSS);
    expect(phone).not.toBeNull();
  });
});

describe("tokens.css, forced colours (WCAG 1.4.1, 1.4.11)", () => {
  const forced = mediaBlock("(forced-colors: active)", "Highlight");

  test("the selected tab's bar is kept, in Highlight", () => {
    const bar = rule(forced, '.ui-tab[aria-selected="true"]::after');
    expect(bar).toContain("forced-color-adjust: none");
    expect(bar).toContain("background: Highlight");
  });

  test("a pressed toggle and the highlighted option take the system selection, their insides following", () => {
    const fill = rule(forced, '[aria-pressed="true"],\n  .ui-palette-option[data-highlighted],\n  .cm-tooltip-autocomplete > ul > li[aria-selected]');
    expect(fill).toContain("forced-color-adjust: none");
    expect(fill).toContain("background: Highlight !important");
    expect(fill).toContain("color: HighlightText !important");
    expect(rule(forced, ':is([aria-pressed="true"], .ui-palette-option[data-highlighted]) *')).toContain("color: inherit !important");
  });

  test("a current link is underlined in Highlight; the picker's current option and a current step are edged", () => {
    expect(rule(forced, 'a[aria-current]:not([aria-current="false"])')).toContain("text-decoration-color: Highlight");
    expect(rule(forced, '[role="option"][aria-current="true"]')).toContain("solid Highlight");
    expect(rule(forced, '[aria-current="step"]')).toContain("solid Highlight");
  });
});

describe("reflow: nothing scrolls the page sideways (WCAG 1.4.10)", () => {
  test("a stacked table's scroll box is a plain block where it stacks, and scrolls where it does not", () => {
    expect(CSS).toMatch(/\.ui-table-scroll \{ overflow-x: auto; \}/);
    expect(mediaBlock("(max-width: 639px)", '.ui-table[data-mobile="stack"] .ui-table-scroll')).toContain('.ui-table[data-mobile="stack"] .ui-table-scroll { overflow: visible; }');
  });

  test("long inline code wraps between its pieces, over any page's nowrap", () => {
    expect(rule(CSS, ".ui-inline-code.ui-inline-code--long")).toContain("white-space: normal");
  });
});

describe("commands and the docs head (design review)", () => {
  test("a command's units (an argument, `| sh`, a URL's scheme and host) are boxes that never break while they fit", () => {
    const unit = rule(CSS, ".ui-cmd-arg, .ui-cmd-host");
    expect(unit).toContain("display: inline-block");
    expect(unit).toContain("max-width: 100%");
  });

  test("docs: 'On this page' under the head takes the head's rule as its top edge (one rule there)", () => {
    expect(rule(DOCS_CSS, ".docs-head + .docs-toc-details")).toContain("border-top: 0");
  });
});

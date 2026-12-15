# src/ui: one markup for the browser and the Worker

Build pages from these functions. They return DOM-free trees (`tree.ts`) that render two ways:
`toFoldkit(h, node, handlers)` inside a Foldkit view, `toHtml(node)` in the Worker's no-JS HTML.
Same markup, same classes, so the two can no longer drift. Every class is defined once in
`src/tokens.css`; pages never restyle a `ui-*` class (add a page class for layout only).

```ts
import { cell, col, heading, lead, commandRow } from "../../ui/components.ts";
import { toFoldkit } from "../../ui/foldkit.ts";   // client
import { toHtml } from "../../ui/tree.ts";         // Worker
const hero = cell({ as: "section", labelledBy: "hero-title" }, [
  col(1, 6, [heading(1, [copy.h1], { id: "hero-title", size: "display", second: copy.h1Second }), lead(copy.lead), commandRow({ command: FACTS.install.npx })]),
]);
h.div([], [toFoldkit(h, hero, onAction)]);  // or: toHtml(hero)
```

## Tree (`tree.ts`)

- `el(tag, attrs, children)`: attributes are a closed, typed set (`class id href role tabindex type scope colspan lang for rel target title hidden open datetime`, form attributes, SVG presentation attributes) plus any `aria-*` / `data-*`. Unknown attributes, `javascript:` URLs and hand-written `data-action` throw.
- `on: { click: [action, arg] }` renders `data-action` + `data-action-arg`. `copy` and `tab` are handled by `behaviors.ts` by delegation; any other action needs `toFoldkit`'s action handler (it becomes `h.OnClick`). `on.input` / `on.change` name an action that receives the value (Foldkit only).
- `vars: { "--x": "1" }` sets inline custom properties (nothing else may be inline). `inner: trusted(html)` puts trusted markup (figure SVG) inside an element; Foldkit never diffs inside it.
- `key: "..."` makes a keyed element. **Imperative widget host**: `el("div", { "data-mount": "figure:lease", key: "lease", inner: trusted(figureCardHtml(...)) })`, then `toFoldkit(h, node, { mount: (name) => name === "figure:lease" ? h.OnMount(MountLease()) : fail(name) })`. A `data-mount` without a key or without a mount handler throws; return `null` from `mount` only if you mount it another way.
- `br` and `hr` are void elements (`el("br")`); `blockquote` is a quotation on a 2px ink rule, `hr` the 1px rule.
- `toHtml(node)` escapes text and attribute values; `textOf`, `walk`, `cx(...)` are helpers.

## Frame and rhythm

| Function | Markup / classes |
|---|---|
| `cell(opts, children)` | `.cell` (`--panel`, `--ink`, `--tight`, `--flush`): ink rule on top, inset padding, 12-col grid. `as: "section"` needs `labelledBy` (the heading id). |
| `inkCell(opts, children)` | `.cell.cell--ink`, the one inverted block per page. Buttons and links invert. |
| `cellRow(cells, { quad })` | `.cell-row`: cells side by side meeting at 1px ink rules; give each cell `span` (sum 12). `quad`: 4 cells, 2x2 at 640-1023, stacked below. Rows stack below 1024. |
| `col(from, to, children)` | `.c-{from}-{to}.ui-flow`: columns of the cell grid at >= 1024, full width below. |
| `flow(children)` | `.ui-flow`: the DESIGN 3a rhythm (label->heading 16, H1->lead 24, H2->body 24, text->buttons/commands 32, command->command 8, paragraphs 16, code->note 12). Put text in a flow or a col: direct children of a cell are 32px apart. |
| `stack(gap, children)` | `.ui-stack.gap-N`: one fixed gap from the 8px scale (1-8 = 4 8 16 24 32 48 64 96). |
| `actions(children)` | `.ui-actions`: a wrapping row of buttons, 16px apart. |

## Type

`tlaPlus()` renders "TLA" with a real `<sup>+</sup>` (the Plex subset has no ⁺); `withTlaPlus(text, { plain? })` swaps every "TLA⁺" in a string for it (`plain: true` also a plain "TLA+"; the shell writes every TLA⁺ this way) ("The TLA⁺ Arena…"). Do not put it inside a flex container's direct text (flex drops the spaces around it). `heading(level, children, { id, size: "display"|"h1"|"h2"|"h3", second })` (`.ui-display`, `.ui-h1..3`; `second` adds a muted same-size line `.ui-heading-second` inside the heading), `lead(children)` `.ui-lead`, `small(children)` `.ui-small`, `label(children, { as, tone })` `.ui-label` (mono 12 uppercase), `prose(children)` `.ui-prose` (17/28, 68ch, styles its own h2/h3/lists/code), `code(text)` inline mono, never broken (up to 30 characters it does not wrap at all; longer code wraps only after a space, `/`, `=` or `,`, cut by `codePieces(text, breakAfter)`), `kbd(text)` `.ui-kbd`. Every `:not(pre) > code` is `white-space: nowrap`, so code that can run past about 30 characters must go through `code()` (or `codePieces`), never a raw `el("code")`, or it overflows a phone. Plain `h1 h2 h3 p a` already carry the base roles; `.ui-muted` is the muted tone.

## Components

| Function | Notes |
|---|---|
| `button({ label, variant: "solid"\|"line"\|"text", href?, on? })` | `.ui-btn.ui-btn--solid/--line/--text`, 44px. `href` makes a link. `text` is the quiet action: ink text with the link underline, no box, same focus ring, 44px tall through padding; put several in `actions()` ("Copy page as Markdown", "View Markdown"). |
| `link({ href, label, external?, saysExternal?, download? })` | `.ui-link`. External (`http(s)://`): drawn ↗ (`.ui-ext`, aria-hidden) and sr-only " (external)" unless `saysExternal`. `download: true` or a file name. |
| `commandRow({ command })` | `.ui-cmd`: `$` prompt (aria-hidden, not copied), copy button "Copy command: …". Wraps only between arguments (each a `.ui-cmd-arg`); only an argument wider than the row (a URL) breaks inside. |
| `codeBlock({ title, code, lang, numbered?, marks?, violated?, copy?, flush? })` | `.ui-code`: 32px title bar (44 below 1024), copy button "Copy {title}", `<pre tabindex=0 role=region>`, never wraps. `marks: [n]` 2px ink bar; `violated: [{ line, note? }]` signal bar plus a text note after the code, or on its own row under it when the two do not fit the visible width (always below 640). A region that overflows sideways fades its cut edge (`data-overflow`, set by behaviors.ts). `regionLabel` renames the scroll region (two blocks with one name trip axe's landmark-unique). `lang`: `tla cfg sh json yaml ts js c zig toml lua text` (`langFromFence(info)` maps fence names). |
| `terminalBlock({ command, output, marks?, violated?, regionLabel? })` | `.ui-code.ui-term`: title bar is the command (copied); output verbatim. |
| `table({ caption, head (text or markup), rows, numeric?, rowHeaders?, mobile: "scroll"\|"stack", captionHidden? })` | `.ui-table`: real table, `scope`, label-style head, 12px row padding, ink top/bottom, soft row rules. `numeric: [i]` right-aligns tabular figures. Below 640: `scroll` (focusable region, caption stays put) or `stack` (rows reflow, labels from the head). Add `.ui-table--bleed` to run the rules to the cell edges. |
| `barTable({ caption, nameHeader, valueHeader, rows: [{ name, value, valueText, ours? }] })` | `.ui-bars`: one row per item, a 12px bar sized as a share of the largest value, **no numeral drawn**; `valueText` is sr-only. The `ours` row is solid ink. Names above bars below 640. |
| `points([{ lead, body }])` (lead: text or markup) | `.ui-points`: ink 500 lead-in, muted elaboration, 16px apart. |
| `ruledList(items)` | `.ui-ruled`: rows between ink rules, soft rules inside (install rows). |
| `callout({ label, tone? }, children)` | `div.ui-callout.ui-flow[role=note][data-kind]`: a note between two ink rules, opened by its Label word. `tone` (`note` default, `tip`, `important`, `warning`) only sets `data-kind`: no colour. |
| `tag(text, "default"\|"violated"\|"pass")` | `.ui-tag`, 24px, mono 12 uppercase. Red and green only here and on single words. |
| **Deprecated**, no page uses it; it goes next round. `platePlaceholder({ fig, title, viewBox, hint, readout, stepText, caption, keys? })` | The exact box of a figure card (same classes as `figures/runtime/chrome.ts`, an empty stage of the art's ratio): swap in the real card with no shift. |
| `copyButton({ text, label })` | `.ui-copy` (used by the three above). |
| `skipLink()`, `srOnly(children)`, `liveRegion({ id })` | The shell owns `#ui-status` (`STATUS_REGION_ID`); `behaviors.announce(text)` speaks into it. |

## Form controls (DESIGN 3a)

`input({ id, label, hint?, error?, disabled?, value?, placeholder?, mono?, onInput? })`, `select({ id, label, options, value, onChange? })`, `range({ id, label, min, max, value, onInput? })` wrap the control in `.ui-field` with a visible label, a hint and an error sentence linked by `aria-describedby` (`error` sets `aria-invalid` and the signal border). `checkbox({ id, label (text or markup), checked, on? })`, `radio({ name, legend, value, options, on? })` (a fieldset), `details({ summary, open? }, children)`, `tabs({ id, label, items: [{ id, label, panel }], selected, action?, equalHeight?, headingLevel? })`: without `action`, behaviors.ts switches panels; with it, each tab click is your Foldkit action and you own `selected`. Arrow keys, Home and End work either way; a row too wide for its column scrolls sideways (the selected tab is kept in view). `equalHeight: true` makes every panel as tall as the tallest, so switching moves nothing below. Without JavaScript the tab row is hidden and every static panel shows, stacked under its title (`headingLevel: 2-4` makes the titles real headings; default is a styled paragraph). All 44px, `--rule` borders, hover `--panel`, disabled = faint text + dashed soft border.

## Behaviours (`behaviors.ts`)

`installBehaviors()` runs once in `entry.ts`. Copy buttons write the clipboard and say "Copied." (tip + `#ui-status`); on failure they select the text and say the ⌘C / Ctrl+C sentence. Tabs get keyboard support. `[data-scroll-region]` keeps its tab stop only while it overflows. `searchKeyHint()` gives "⌘K" or "Ctrl K".

## Highlighting (`highlight.ts`)

`tokenize(code, lang)`, `highlightLines(code, lang)`, `highlight(code, lang)` give `span.syn-{keyword,string,number,comment,operator,name}`; the token text always concatenates back to the input. Conservative by design: when a rule is unsure, the text stays plain.

## Shell (`src/layout.ts`)

`shellHeaderTree({ route, interactive })`, `shellDrawerTree`, `shellFooterTree()`, `notFoundTree(path)`, `loadingTree()`, `errorTree(message, detail)` and, for the Worker, `edgeShellTree(route, mainChildren)` = skip link + frame (static header, `main#page-host`, footer) inside `div.edge-fallback`. Render it with `toHtml` into `<div id="root">`; JS-only controls are omitted in the static header and "Menu" jumps to the footer navigation.

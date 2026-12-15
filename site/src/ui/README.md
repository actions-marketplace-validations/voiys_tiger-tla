# src/ui: the tree kit and what the Effect UI kit shares with it

What is left here after the move to Effect UI, and who still needs it.

| file | what | who needs it |
|---|---|---|
| `kit.ts` | the kit written once, `makeKit(renderer)`: every component's markup, classes and checks | the Effect UI kit (`src/components/ui/kit.ts`, `kitFor(h)`) and the tree kit |
| `tree.ts` | a DOM-free node model and `toHtml` | the Worker's Markdown mirrors (`src/content/agent/treeMarkdown.ts`), the tree modules not yet ported, `cx` and the attribute checks the Effect UI kit reuses |
| `components.ts` | `makeKit` over trees (`treeKit` and its functions) | the same tree modules, and tests that compare the two kits |
| `markdown.ts` | the site's Markdown to trees | docs' tree modules and `server/seo.ts`'s plain text, until the docs port moves them onto Effect UI's `MarkdownParser` |
| `highlight.ts` | the tokenizer and `span.syn-*` | both kits (`k.highlight`, `k.codeLine`, code blocks) |
| `Clipboard.ts` | the clipboard service | `CopyButton`, and any page that copies |
| `platform.ts` | Apple or not, read in the browser | `CopyButton`'s sentence, the search palette |

Page code does not lean on the tree kit: a page draws with `kitFor(h)` (`src/components/ui/README.md`).
The tree kit shrinks as the ports land, down to what the Worker's string outputs need.

Every class used by the kit is defined once in `src/tokens.css`; pages compose the kit and never
restyle it. The shell's footer and 404 are in `src/layout.ts`, written once over the kit.

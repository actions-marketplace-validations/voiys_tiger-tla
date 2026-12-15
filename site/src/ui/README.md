# src/ui: what the components share

Small modules every part of the site uses, with no view of their own. The components are in
`src/components/ui/` (see its README for how a page is written).

| Module | What it is |
|---|---|
| `cx.ts` | `cx(...)`: a class list from parts, falsy ones dropped |
| `highlight.ts` | the site's tokenizer for code (`tokenize`, `highlightLines`, `langFromFence`); the kit draws its tokens |
| `Clipboard.ts` | the clipboard as a service (`Clipboard.layer` in the browser, `Clipboard.memory` in tests) |
| `failure.ts` | `describeFailure`: plain words for a failed load or a defect, the detail kept apart |
| `platform.ts` | the reader's platform: `usesAppleKeys` (⌘ or Ctrl in a hint) and `detectOs` (the install tabs) |
| `contrast.test.ts` | every text and background pair in src/tokens.css meets its contrast rule |

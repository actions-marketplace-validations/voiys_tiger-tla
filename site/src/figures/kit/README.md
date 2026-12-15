# Vendored anatomy kit

- Source: https://github.com/wheresryan22/anatomy, file `kit/iso-kit.ts`
- Commit: `1482e84` ("Printable sheets: A4 and Letter PDFs from any figure (#126)")
- Licence: MIT, see `LICENSE.anatomy.txt` (Copyright (c) 2026 Ryan)

**Do not edit `iso-kit.ts`.** To update, re-vendor the file verbatim from a new commit, update the commit
above, then run `bun run figures` and `bun test` (the `figures.css` kit rules and every `*.art.ts` are
regenerated from it; `figures:check` fails if anything drifts).

**Build time only.** Only `src/figures/**/build.ts` and `site/scripts/*` may import this directory.
Browser and Worker code import the generated `*.art.ts` and `figures/runtime/*` instead.
`src/figures/figures.test.ts` enforces this.

**The one local line.** Line 1 of `iso-kit.ts` is `// @ts-nocheck …`: upstream has 30 errors under the site's
`noUncheckedIndexedAccess` (in `ringSeam`, `dotsSvg`, `fadeLineSvg`). Everything after line 1 is byte-identical to
upstream; `figures.test.ts` pins its sha256 (`e9fc988c61a11bfac1f097e62419915ea86b2130ab091f1b50c0e019c907e253`). Exported types still come from the
annotations.

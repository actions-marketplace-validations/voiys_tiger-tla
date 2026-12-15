# Fonts

Two sets live here: the **web fonts** the site serves (woff2, declared in
`src/tokens.css`) and the **OG card fonts** the Edge PNG renderer bundles
(`*.ttf.bin`, exported from `./index.ts`). Both families are IBM Plex
(DESIGN.md v2); the Inter and JetBrains Mono `.ttf.bin` files stay only until
`src/server/og.ts` switches to `OG_PLEX_FONTS`.

## Web fonts (woff2, latin subset)

| File | Family | Axes / weight | Source package (via `npm pack`, no install) |
|---|---|---|---|
| `ibm-plex-sans-latin-wght-normal.woff2` | IBM Plex Sans | variable `wght` 100-700 | `@fontsource-variable/ibm-plex-sans@5.3.1` `files/` |
| `ibm-plex-mono-latin-400-normal.woff2` | IBM Plex Mono | 400 | `@fontsource/ibm-plex-mono@5.3.2` `files/` |
| `ibm-plex-mono-latin-500-normal.woff2` | IBM Plex Mono | 500 | `@fontsource/ibm-plex-mono@5.3.2` `files/` |

Copied byte for byte. Latin range: `U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC,
U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191,
U+2193, U+2212, U+2215, U+FEFF, U+FFFD`.

**Not covered** (fall back to a system font): `← → ↗ ⌘ ⁺`. The kit draws the
external-link arrow as SVG; `⌘K` only shows on Apple platforms (system font has
it); keep `←`, `→` and `⁺` out of UI strings where the fallback would show.

Plex Sans digits are tabular by default (all 600 units), so
`font-variant-numeric: tabular-nums` is a no-op for the sans and safe to keep.

Fallback metric overrides in `tokens.css` (measured with fonttools 4.x, weighted
English letter widths):

- Plex Sans vs Arial / Liberation Sans / Arimo: `size-adjust: 101.26%`,
  `ascent-override: 101.23%`, `descent-override: 27.16%`, `line-gap-override: 0%`.
- Plex Mono (advance 0.600em) vs Menlo / DejaVu Sans Mono / Liberation Mono
  (0.600-0.602em): `size-adjust: 99.66%`; vs Consolas (0.5498em): `109.13%`.

## OG card fonts (`*.ttf.bin`)

| File | Family | Weight | Source |
|---|---|---|---|
| `ibm-plex-sans-400.ttf.bin` | IBM Plex Sans | 400 | `@ibm/plex-sans@2.0.0` `fonts/complete/woff/IBMPlexSans-Regular.woff` |
| `ibm-plex-sans-500.ttf.bin` | IBM Plex Sans | 500 | `@ibm/plex-sans@2.0.0` `fonts/complete/woff/IBMPlexSans-Medium.woff` |
| `ibm-plex-mono-400.ttf.bin` | IBM Plex Mono | 400 | `@ibm/plex-mono@2.5.0` `fonts/complete/woff/IBMPlexMono-Regular.woff` |
| `ibm-plex-mono-500.ttf.bin` | IBM Plex Mono | 500 | `@ibm/plex-mono@2.5.0` `fonts/complete/woff/IBMPlexMono-Medium.woff` |
| `inter-latin-{400,700}.ttf.bin` | Inter | 400, 700 | `@expo-google-fonts/inter@0.4.2`, subset (legacy, delete after the OG switch) |
| `jetbrains-mono-latin-{400,700}.ttf.bin` | JetBrains Mono | 400, 700 | `@expo-google-fonts/jetbrains-mono@0.4.1`, subset (legacy) |

The `@ibm` packages ship no TTF, only WOFF/WOFF2. The Plex `.ttf.bin` files are
the WOFF containers unwrapped to plain sfnt with fonttools (`TTFont(woff,
lazy=True)`, `flavor=None`, `reorderTables=False`); every table is byte-identical
to the WOFF's, checked after writing. They are **not subset**: the `@ibm`
licence reserves the font name "Plex", and subsetting is a modification under
the OFL, so these are the complete fonts (about 170-210 KB each).

Why `.ttf.bin`: `Cloudflare.Website.Vite` applies only workerd's default module
rules (`*.bin` -> `ArrayBuffer`), and Satori cannot read WOFF2.

## Licences

SIL Open Font License 1.1. `OFL-IBMPlex.txt` (from `@ibm/plex-sans@2.0.0`,
identical in `@ibm/plex-mono@2.5.0`; it names the reserved font name "Plex"),
`OFL-Inter.txt`, `OFL-JetBrainsMono.txt`. They ship alongside the fonts.

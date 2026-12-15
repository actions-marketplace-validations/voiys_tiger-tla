# Brand

DESIGN.md v2: the wordmark is `tiger-tla` in IBM Plex Mono 500, ink only, an
ordinary hyphen; no red anywhere in the mark. The favicon is a solid ink square
with a paper bar across its middle, the same in light and dark tabs.

| File | What | Made with |
|---|---|---|
| `favicon.svg` | 16x16 source: ink `#171612` square, paper `#fcfbf8` bar 8x2 at (4, 7) | hand-written, `crispEdges` |
| `favicon.ico` | 16, 32, 48 px | `rsvg-convert` each size from `favicon.svg`, then `magick f16.png favicon-32.png f48.png favicon.ico` |
| `favicon-32.png` | 32 px | `rsvg-convert -w 32 -h 32 favicon.svg` |
| `favicon.png` | 192 px (Android, manifest-style) | `rsvg-convert -w 192 -h 192 favicon.svg` |
| `apple-touch-icon.png` | 180 px (opaque; iOS rounds the corners) | `rsvg-convert -w 180 -h 180 favicon.svg` |
| `wordmark.svg` | the wordmark as outlines, `fill="currentColor"` (for README, OG, anywhere the web font is absent) | IBM Plex Mono Medium (`../fonts/ibm-plex-mono-500.ttf.bin`) glyph outlines via fonttools `SVGPathPen` (composites decomposed), advance widths as set, no kerning (monospace) |

The site itself sets the wordmark as live text (`.ui-wordmark`), so it inherits
the theme and stays selectable; `wordmark.svg` is for places outside the page.

`scripts/sync-assets.ts` copies the favicon files to `public/` (they are served
from the site root). Re-render the PNG and ICO files whenever `favicon.svg`
changes, with the commands above (rsvg-convert 2.x, ImageMagick 7).

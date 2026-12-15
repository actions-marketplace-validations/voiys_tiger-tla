/**
 * The OG cards' fonts for `@cf-wasm/og/workerd` (consumed by `src/server/og.ts`): IBM Plex Sans and
 * IBM Plex Mono, 400 and 500, the site's own families (DESIGN.md: site and cards in one family). See
 * README.md for provenance and the licence.
 *
 * Every `*.ttf.bin` import is an `ArrayBuffer` at runtime: alchemy's Vite Worker build applies
 * workerd's default module rules (`*.bin` -> Data), so the fonts ship inside the Worker bundle. No
 * network fetch. Import this module from Edge code only (never from the client bundle).
 */
import type { Font } from "@cf-wasm/og/workerd";

import plexMonoMedium from "./ibm-plex-mono-500.ttf.bin";
import plexMonoRegular from "./ibm-plex-mono-400.ttf.bin";
import plexSansMedium from "./ibm-plex-sans-500.ttf.bin";
import plexSansRegular from "./ibm-plex-sans-400.ttf.bin";

/** CSS `fontFamily` names to use in Satori element styles. */
export const OG_FONT_FAMILY = {
  sans: "IBM Plex Sans",
  mono: "IBM Plex Mono",
} as const;

/** Pass as `fonts: [...OG_FONTS]` to `ImageResponse.async(element, { width: 1200, height: 630, fonts })`. Weights 400 and 500 only (the site uses no other). */
export const OG_FONTS: ReadonlyArray<Font> = [
  { name: OG_FONT_FAMILY.sans, data: plexSansRegular, weight: 400, style: "normal" },
  { name: OG_FONT_FAMILY.sans, data: plexSansMedium, weight: 500, style: "normal" },
  { name: OG_FONT_FAMILY.mono, data: plexMonoRegular, weight: 400, style: "normal" },
  { name: OG_FONT_FAMILY.mono, data: plexMonoMedium, weight: 500, style: "normal" },
];

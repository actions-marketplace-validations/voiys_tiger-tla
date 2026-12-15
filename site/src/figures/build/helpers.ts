/**
 * Build-time helpers shared by every `<name>/build.ts`. Imports the vendored kit, so it is build-time
 * only like the kit itself (figures.test.ts allows kit imports from `**\/build.ts`, `src/figures/build/`
 * and `site/scripts/` only).
 *
 *   const P = k.fitProjection(points, W, H, { pad: 30, azimuth: 45 });
 *   const svg = k.figureSvg({ width: W, height: H, label, body: [benchBase(P, PLATE), …, part("token", …)] });
 *   export default () => artOf(svg, P);
 */
import * as k from "../kit/iso-kit.ts";
import type { FigureArt } from "../runtime/types.ts";

export { k };

/** `ART` for `<name>.art.ts`: the svg plus the screen vectors of the world axes. Checks the markup contract. */
export function artOf(svg: string, P: k.Projection): FigureArt {
  if (!svg.startsWith("<svg")) throw new Error("artOf: pass the k.figureSvg(...) string");
  for (const match of svg.matchAll(/<g\b[^>]*\bdata-part="/g)) {
    if (!match[0].startsWith('<g data-part="')) throw new Error(`artOf: data-part must be the first attribute of its <g> (use part()): ${match[0]}`);
  }
  const ids = [...svg.matchAll(/<g data-part="([^"]+)"/g)].map((m) => m[1]!);
  const dupes = ids.filter((id, index) => ids.indexOf(id) !== index);
  if (dupes.length) throw new Error(`artOf: duplicate data-part ids: ${[...new Set(dupes)].join(", ")}`);
  const round = (v: k.Flat): [number, number] => [Math.round(v[0] * 10000) / 10000, Math.round(v[1] * 10000) / 10000];
  return { svg, axes: { x: round(k.axisVector(P, [1, 0, 0])), y: round(k.axisVector(P, [0, 1, 0])), z: round(k.axisVector(P, [0, 0, 1])) } };
}

/**
 * A moving or switchable part: `<g data-part="id" class="…">`. Draw it at REST; poses translate it
 * (`move`) and toggle `data-on`. Shared state classes in figures.css: `fig-lamp` (red when on: the
 * violation only), `fig-pass` (green when on: a passing check only), `fig-lit` (the lit accent when on),
 * `fig-hide` (hidden unless on).
 */
export function part(id: string, svg: string, { className }: { readonly className?: string } = {}): string {
  if (!/^[a-z][a-z0-9-]*$/.test(id)) throw new Error(`part: id "${id}" must be kebab-case`);
  return `<g data-part="${id}"${className ? ` class="${className}"` : ""}>${svg}</g>`;
}

/** Machine-displayed text (a digit window): `<text data-text="id">` in a face plane (`k.sideMatrix`/`k.topMatrix`). */
export function textSlot(id: string, transform: string, initial: string, { size = 6, anchor = "middle", x = 0, y = 0, tone = "hi" }: { size?: number; anchor?: "start" | "middle" | "end"; x?: number; y?: number; tone?: k.Tone } = {}): string {
  if (!/^[a-z][a-z0-9-]*$/.test(id)) throw new Error(`textSlot: id "${id}" must be kebab-case`);
  const safe = initial.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  return `<g transform="${transform}"><text class="iso-face-text fig-digits" data-tone="${tone}" data-text="${id}" x="${x}" y="${y}" font-size="${size}" text-anchor="${anchor}">${safe}</text></g>`;
}

/**
 * The standard bench plate every anatomy example stands on: halo, 4 two-part feet, slab with bevel,
 * inset groove, corner screws with rings, a ruler strip with ticks along the front, a label plate with
 * three rule lines. About 12 solids. `plan` is the plate's floor plan; its top is at z = 0.
 */
export function benchBase(P: k.Projection, plan: k.Plan, { height = 10, foot = 5, ruler = true, label = true }: { height?: number; foot?: number; ruler?: boolean; label?: boolean } = {}): string {
  const depth = (x: number, y: number) => k.depthOf([x, y, 0], P);
  const out = [`<path class="iso-halo" d="${k.haloOf(plan, -height - foot, height, P)}"/>`];
  for (const [x, y] of k.corners(plan, 22).sort((a, b) => depth(...a) - depth(...b))) {
    out.push(k.solidSvg(k.cylinder(x, y, 7, -height - foot, 1.6, P, 24), { tone: "lo" }));
    out.push(k.solidSvg(k.cylinder(x, y, 5.4, -height - foot + 1.6, foot - 1.6, P, 24), { tone: "mid" }));
  }
  out.push(k.solidSvg(k.slabOf(plan, -height, height, P, 8, 1.6), { tone: "mid" }));
  out.push(k.lineSvg(k.planOutline(k.insetPlan(plan, 5), 0, P), { tone: "lo" }));
  const screws = k.corners(plan, 10);
  out.push(k.lineSvg(screws.map(([x, y]) => k.ring(x, y, 2.2, 0, P, 16)).join(""), { tone: "lo" }));
  out.push(k.dotsSvg(screws.map(([x, y]) => k.iso([x, y, 0], P)), { size: 0.5 }));
  if (ruler) {
    const strip: k.Plan = { x: plan.x + 16, y: plan.y + plan.d - 15, w: Math.min(150, plan.w * 0.55), d: 7, r: 1 };
    out.push(k.solidSvg(k.slabOf(strip, 0, 0.6, P, 3), { tone: "lo", crease: "none" }));
    const ticks = k.topTicks(strip.x + 4, strip.x + strip.w - 4, 4, 5, strip.y + 0.8, 0.6, [2, 3.6], P);
    out.push(k.lineSvg(ticks.minor, { tone: "lo" }), k.lineSvg(ticks.major, { tone: "mid" }));
  }
  if (label) {
    const plate: k.Plan = { x: plan.x + plan.w - 72, y: plan.y + plan.d - 17, w: 54, d: 10, r: 1.2 };
    out.push(k.solidSvg(k.slabOf(plate, 0, 0.8, P, 3), { tone: "lo", crease: "none" }));
    out.push(k.lineSvg([16, 30, 24].map((len, i) => k.lineOnTop([plate.x + 5, plate.y + 2.6 + i * 2.4], [plate.x + 5 + len, plate.y + 2.6 + i * 2.4], 0.8, P)).join(""), { tone: "lo", free: true }));
    out.push(k.dotsSvg([k.iso([plate.x + plate.w - 4, plate.y + 3, 0.8], P), k.iso([plate.x + plate.w - 4, plate.y + plate.d - 3, 0.8], P)], { size: 0.42 }));
  }
  return out.join("");
}

/** Painter's order helper: collect items with a depth key, emit far to near. */
export function painter(P: k.Projection) {
  const items: Array<{ key: number; svg: string }> = [];
  return {
    /** Put `svg` at the depth of world point `at` (plus `bias` to settle ties between touching parts). */
    at: (at: k.Point3, svg: string, bias = 0) => items.push({ key: k.depthOf(at, P) + bias, svg }),
    /** Put `svg` before everything (the base) or after everything (a part that is always in front). */
    first: (svg: string) => items.push({ key: -Infinity, svg }),
    last: (svg: string) => items.push({ key: Infinity, svg }),
    svg: () => [...items].sort((a, b) => (a.key === b.key ? 0 : a.key < b.key ? -1 : 1)).map((item) => item.svg).join(""),
  };
}

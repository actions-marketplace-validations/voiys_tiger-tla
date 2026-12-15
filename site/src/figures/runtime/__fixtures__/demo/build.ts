/**
 * FIXTURE build (copy-paste skeleton): draw everything once with the kit, at rest, and return the art.
 * scripts/build-figures.ts writes it to demo.art.ts. Moving parts go in part(id, …) at their rest pose.
 */
import { artOf, k, painter, part, textSlot } from "../../../build/helpers.ts";
import type { FigureArt } from "../../types.ts";
import { STRIDE } from "./model.ts";

const W = 600;
const H = 300;
const PLATE: k.Plan = { x: -72, y: -36, w: 144, d: 72, r: 6 };
const TRACK: k.Plan = { x: -50, y: -4, w: 100, d: 18, r: 2 };
const TOKEN: k.Plan = { x: -STRIDE - 7, y: -2, w: 14, d: 14, r: 2 };
const LAMP: k.Plane = [48, -24];

export default function build(): FigureArt {
  const P = k.fitProjection([...k.boxCorners(PLATE, -8, 0), [LAMP[0], LAMP[1], 18]], W, H, { pad: 30, azimuth: 45 });
  const S = k.solidSvg;
  const L = k.lineSvg;
  const paint = painter(P);
  paint.first(
    `<path class="iso-halo" d="${k.haloOf(PLATE, -8, 8, P)}"/>` +
      S(k.slabOf(PLATE, -8, 8, P, 6, 1.2), { tone: "mid" }) +
      L(k.planOutline(k.insetPlan(PLATE, 4), 0, P), { tone: "faint" }),
  );
  const ticks = k.topTicks(TRACK.x + 3, TRACK.x + TRACK.w - 3, STRIDE / 2, 2, TRACK.y + 0.6, 2, [1.6, 3], P);
  paint.at([0, TRACK.y + TRACK.d / 2, 0], S(k.slabOf(TRACK, 0, 2, P, 3, 0.4), { tone: "lo" }) + L(ticks.minor, { tone: "lo" }) + L(ticks.major, { tone: "mid" }));
  paint.at([LAMP[0], LAMP[1], 6], part("lamp", S(k.cylinder(LAMP[0], LAMP[1], 6, 0, 6, P, 24), { tone: "lo" }) + S(k.cylinder(LAMP[0], LAMP[1], 4, 6, 6, P, 24, 0.4), { tone: "hi" }), { className: "fig-lamp" }));
  paint.at([-40, 20, 0], textSlot("digits", k.topMatrix([-40, 26], 0, P, "x"), "0", { size: 9, anchor: "middle" }));
  paint.last(part("token", S(k.slabOf(TOKEN, 2, 5, P, 3, 0.5), { tone: "hi", lit: true })));
  const svg = k.figureSvg({
    width: W,
    height: H,
    label: "Fixture: a token on a short track with three stops, a counter engraved on the plate, and a lamp that turns red past the limit.",
    body: paint.svg(),
  });
  return artOf(svg, P);
}

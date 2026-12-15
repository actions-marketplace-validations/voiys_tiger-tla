/**
 * Fig 2 · checker: a card-filing bench. An eight-shelf cabinet (one shelf per search level, a brass tally
 * per shelf), a lift carriage on two guide posts beside it, a stamp press on a pedestal, and a chute that
 * drops repeats into a bin with its own tally. Parts list and mapping: the comment at the top of model.ts.
 * Everything is drawn at REST (lift at shelf 1, flags down, ram up); MODELS poses it.
 */
import { artOf, benchBase, k, part, textSlot } from "../build/helpers.ts";
import { DEFAULT_TERMS, inTerms } from "../runtime/terms.ts";
import type { FigureArt } from "../runtime/types.ts";
import { CHAIN_PLACE, LEVELS, PITCH, RISE, SHELVES, STROKE, WORDS } from "./model.ts";

type V3 = [number, number, number];

const W = 600;
const H = 600;
const AZIMUTH = 54;
const ELEVATION = 24;

// ---- world (x across the front, y toward the viewer, z up; 1 unit ~ 1 px of the real thing) ----------
const BENCH: k.Plan = { x: -118, y: -82, w: 224, d: 86, r: 8 };

// cabinet carcass
const CX0 = -104;
const CX1 = -20;
const CY0 = -64;
const FRONT = -22;
const PANEL = 3;
const PLINTH = 8;
const BOARD = 8;
/** Bottom of shelf s's board (s = 1 is the top shelf). */
const boardZ = (s: number): number => PLINTH + (SHELVES - s) * PITCH;
/** Shelf s's floor: where its slips stand and the carriage platform docks. */
const floorZ = (s: number): number => boardZ(s) + BOARD;
const TOP = boardZ(1) + PITCH;
const CROWN = TOP + BOARD;
const CROWN_H = 7;
const FRAME_X = -38;
const STILE_X = -98;
const PROUD = 2;
const FACE = FRONT + PROUD;

// slip bundles: one unit of length per state filed, growing left from the entrance side
const SLIP = 1.5;
const BUNDLE_X1 = FRAME_X - 2;
const BUNDLE_Y: [number, number] = [-57, -25];
const BUNDLE_H = 11;
// marker flags live in a slot in each shelf's front rail: tucked out of sight until the chain is raised
const RAIL = 2;
const FLAG_W = 5;
const FLAG_Y: [number, number] = [FRONT - 1.6, FRONT - 0.6];
/** The pointer chain runs just in front of the rails, through an eyelet on each raised flag. */
const CHAIN_Y = FRONT + 0.4;
/** Eyelet height on a flag, above its rail top when raised. */
const EYE = 4.4;
/** A flag's span at rest (hidden in the rail) and raised (RISE higher, still 0.6 deep in its slot). */
const flagZ = (s: number): [number, number] => [boardZ(s) + 0.4, floorZ(s) - 0.2];
const flagX = (s: number): number => BUNDLE_X1 - (CHAIN_PLACE[s - 1]! + 0.5) * SLIP;

// lift
const POST_X = -15;
const POSTS: ReadonlyArray<number> = [-59, -27];
const POST_R = 2.2;
const YOKE_Z = CROWN + CROWN_H;

// press
const PX = 30;
const PRESS = { x0: PX, x1: PX + 30, y0: -60, y1: -26, top: 26 };
const COLUMN: k.Plane = [PX + 24, -51];
const RAM: k.Plane = [PX + 19, -38];
const DIE = { x0: PX + 12, x1: PX + 26, y0: -45, y1: -31 };
const DIE_TOP = PRESS.top + 4 + 6;
const CARD_TOP = DIE_TOP + 0.6;
const STAMP_Z = CARD_TOP + STROKE;

// chute and bin
const CHUTE_RUN: V3 = [26, 0, -15];
const BIN = { x0: PX + 46, x1: PX + 72, y0: -54, y1: -28, h: 20, wall: 1.5 };

// tally windows (shelves and bin share one size: two digits at 8 units)
const TALLY = { w: 14, h: 12, inset: 1.2, size: 8 };

export default function build(): FigureArt {
  const P = k.fitProjection(
    [
      ...k.boxCorners(BENCH, -15, 0),
      ...k.boxCorners({ x: CX0 - 2, y: CY0 - 2, w: CX1 - CX0 + 4, d: FRONT - CY0 + 4, r: 0 }, 0, CROWN + CROWN_H),
      ...k.boxCorners({ x: POST_X - 4, y: POSTS[0]! - 4, w: 16, d: POSTS[1]! - POSTS[0]! + 8, r: 0 }, 0, YOKE_Z + 14),
    ],
    W,
    H,
    { pad: 34, azimuth: AZIMUTH, elevation: ELEVATION },
  );
  const at = (p: V3): k.Flat => k.iso(p, P);
  const S = k.solidSvg;
  const L = k.lineSvg;
  const D = k.dotsSvg;
  const slab = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, steps = 2, bevel = 0, r = 0.4) =>
    k.slabOf({ x: x0, y: y0, w: x1 - x0, d: y1 - y0, r }, z0, z1 - z0, P, steps, bevel);
  const path3 = (points: V3[], closed = false) => k.pathOf(points.map(at), closed);
  /** A closed rounded slot on a face: `u` runs along the face, `z` up; `place` puts (u, z) in the world. */
  const slot = (u0: number, u1: number, z0: number, z1: number, r: number, place: (u: number, z: number) => V3) =>
    path3(k.roundedPlan({ x: u0, y: z0, w: u1 - u0, d: z1 - z0, r }, 4).map(([u, z]) => place(u, z)), true);
  const onFront = (y: number) => (u: number, z: number): V3 => [u, y, z];
  const onSide = (x: number) => (u: number, z: number): V3 => [x, u, z];
  const view = (() => {
    const c = k.cameraOf(P);
    return [c.cosA * c.cosE, c.sinA * c.cosE, c.sinE] as V3;
  })();

  /** A box on any three edges (a sloped chute, a tilted card), shaded like the kit's prisms. */
  function para(o: V3, a: V3, b: V3, c: V3): k.SolidPaths {
    const add = (p: V3, q: V3, s = 1): V3 => [p[0] + q[0] * s, p[1] + q[1] * s, p[2] + q[2] * s];
    const cross = (p: V3, q: V3): V3 => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
    const dot = (p: V3, q: V3) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
    const unit = (p: V3): V3 => {
      const n = Math.hypot(...p) || 1;
      return [p[0] / n, p[1] / n, p[2] / n];
    };
    const centre = add(add(add(o, a, 0.5), b, 0.5), c, 0.5);
    const axes: Array<[V3, V3, V3]> = [
      [a, b, c],
      [b, c, a],
      [c, a, b],
    ];
    const faces: Array<{ pts: V3[]; n: V3 }> = [];
    for (const [u, v, w] of axes) {
      for (const s of [0, 1]) {
        const base = add(o, u, s);
        const pts: V3[] = [base, add(base, v), add(add(base, v), w), add(base, w)];
        const mid = add(add(base, v, 0.5), w, 0.5);
        let n = unit(cross(v, w));
        if (dot(n, [mid[0] - centre[0], mid[1] - centre[1], mid[2] - centre[2]]) < 0) n = [-n[0], -n[1], -n[2]];
        faces.push({ pts, n });
      }
    }
    const corners: k.Flat[] = [];
    for (const i of [0, 1]) for (const j of [0, 1]) for (const l of [0, 1]) corners.push(at(add(add(add(o, a, i), b, j), c, l)));
    const hull = convexHull(corners);
    const facing = faces.filter((f) => dot(f.n, view) > 1e-9);
    const top = facing.reduce<(typeof facing)[number] | null>((best, f) => (f.n[2] > 0.5 && (!best || f.n[2] > best.n[2]) ? f : best), null);
    const { sinA, cosA } = k.cameraOf(P);
    const shades: string[][] = [[], [], [], []];
    for (const f of facing) {
      if (f === top) continue;
      const h = Math.hypot(f.n[0], f.n[1]) || 1;
      const lit = ((f.n[0] / h) * -sinA + (f.n[1] / h) * cosA + 1) / 2;
      shades[Math.min(3, Math.max(0, Math.floor(lit * 4)))]!.push(k.pathOf(f.pts.map(at), true));
    }
    const crease: string[] = [];
    if (top) {
      const key = (p: V3) => p.map((v) => v.toFixed(3)).join(",");
      for (let i = 0; i < 4; i++) {
        const p = top.pts[i]!;
        const q = top.pts[(i + 1) % 4]!;
        const shared = facing.some((f) => f !== top && f.pts.some((r) => key(r) === key(p)) && f.pts.some((r) => key(r) === key(q)));
        if (shared) crease.push(k.pathOf([at(p), at(q)]));
      }
    }
    return {
      fill: k.pathOf(hull, true),
      outline: k.pathOf([...hull, hull[0]!]),
      crease: crease.join(""),
      top: top ? k.pathOf(top.pts.map(at), true) : "",
      shades: shades.map((list) => list.join("")),
    };
  }

  /** A brass tally plate on a face at y = `y`, centred on x = `cx`, z = `cz`, with its digit window. */
  function tally(id: string, cx: number, y: number, cz: number): string {
    const { w, h, inset, size } = TALLY;
    const front = y + 0.6;
    const plate = S(slab(cx - w / 2, cx + w / 2, y, front, cz - h / 2, cz + h / 2, 2, 0.3, 0.6), { tone: "mid" });
    const x0 = cx - w / 2 + inset;
    const x1 = cx + w / 2 - inset;
    const z0 = cz - h / 2 + inset;
    const z1 = cz + h / 2 - inset;
    const win = slot(x0, x1, z0, z1, 0.8, onFront(front));
    const shadow = path3([
      [x0 + 0.2, front, z1 - 0.9],
      [x1 - 0.2, front, z1 - 0.9],
    ]);
    const baseline = cz - size * 0.35;
    return (
      plate +
      `<path class="iso-fill" d="${win}"/>` +
      L(shadow, { tone: "faint" }) +
      L(win, { tone: "lo" }) +
      textSlot(id, k.sideMatrix([cx, front], baseline, P, "left"), "", { size, anchor: "middle" })
    );
  }

  const out: string[] = [];

  // ---- base ------------------------------------------------------------------------------------------------
  out.push(benchBase(P, BENCH, { label: false }));
  out.push(`<path class="iso-halo" d="${k.haloOf({ x: CX0, y: CY0, w: CX1 - CX0 + 20, d: FRONT - CY0, r: 4 }, 0, 30, P)}"/>`);
  out.push(`<path class="iso-halo" d="${k.haloOf({ x: PRESS.x0, y: PRESS.y0, w: BIN.x1 - PRESS.x0, d: BIN.y1 - PRESS.y0, r: 4 }, 0, 16, P)}"/>`);

  // ---- cabinet -------------------------------------------------------------------------------------------
  out.push(S(slab(CX0 + 2, CX1 - 2, CY0 + 2, FRONT - 2, 0, PLINTH, 2, 0.5), { tone: "lo" }));
  out.push(S(slab(CX0 + PANEL, CX1 - PANEL, CY0, CY0 + PANEL, PLINTH, TOP), { tone: "mid" }));
  out.push(S(slab(CX0, CX0 + PANEL, CY0, FRONT, PLINTH, TOP + BOARD), { tone: "mid" }));
  for (let s = SHELVES; s >= 1; s--) {
    const z0 = boardZ(s);
    const floor = floorZ(s);
    const level = LEVELS[s - 1]!;
    // the shelf board; its front rail is drawn after the flag so the parked flag hides inside it
    out.push(S(slab(CX0 + PANEL, CX1 - PANEL, CY0 + PANEL, FRONT - RAIL, z0, floor, 2, 0.5), { tone: "mid" }));
    // the card rod the slips are threaded on, end to end under the stiles
    out.push(S(slab(STILE_X - 2, FRAME_X + 2, -34, -32.4, floor + 2, floor + 3.4, 2, 0, 0.5), { tone: "lo", crease: "none" }));
    // the slips filed at this level: a bundle as long as the level is big
    const x0 = BUNDLE_X1 - level.fresh * SLIP;
    const edges: string[] = [];
    for (let x = BUNDLE_X1 - 3; x > x0 + 0.6; x -= 3) edges.push(k.segment([x, BUNDLE_Y[1], floor], [x, BUNDLE_Y[1], floor + BUNDLE_H], P));
    // a follower plate holds the bundle upright at its open end
    const follower = S(slab(x0 - 1.4, x0, BUNDLE_Y[0] + 1, BUNDLE_Y[1] + 1, floor, floor + BUNDLE_H + 2, 2, 0.3, 0.5), { tone: "mid" });
    const bundle = S(slab(x0, BUNDLE_X1, BUNDLE_Y[0], BUNDLE_Y[1], floor, floor + BUNDLE_H, 2, 0, 0.3), {
      tone: "hi",
      inner: L(edges.join(""), { tone: "faint" }),
    });
    out.push(part(`shelf-${s}`, follower + bundle, { className: "fig-hide" }));
    if (s === SHELVES) {
      // the lamp on the lowest shelf: housing, then the lens (red only when the rule breaks)
      const [lx, ly] = [-91, -28.6];
      out.push(S(k.cylinder(lx, ly, 3.8, floor, 1.2, P, 20, 0.3), { tone: "lo" }), S(k.cylinder(lx, ly, 3.2, floor + 1.2, 3.4, P, 20, 0.4), { tone: "mid" }));
      const lens = k.cylinder(lx, ly, 2.5, floor + 4.6, 2.6, P, 18);
      out.push(part("lamp", S({ ...lens, outline: "" }, { tone: "hi" }), { className: "fig-lamp" }) + L(lens.outline, { tone: "hi", className: "iso-edge" }));
    }
    // the marker flag, parked inside the rail; on the last step it rises out of its slot
    const fx = flagX(s);
    const [fz0, fz1] = flagZ(s);
    const flagPaths = slab(fx - FLAG_W / 2, fx + FLAG_W / 2, FLAG_Y[0], FLAG_Y[1], fz0, fz1, 2, 0.2, 0.4);
    const eyelet = D([at([fx, CHAIN_Y, floorZ(s) + EYE - RISE])], { size: 0.9, tone: "hi" });
    if (s === SHELVES) {
      // the failing state: red when the rule breaks, its ink outline kept
      out.push(part(`mark-${s}`, part("fail", S({ ...flagPaths, outline: "" }, { tone: "hi", crease: "lo" }), { className: "fig-lamp" }) + L(flagPaths.outline, { tone: "hi", className: "iso-edge" }) + eyelet));
    } else {
      out.push(part(`mark-${s}`, S(flagPaths, { tone: "hi", crease: "lo" }) + eyelet, { className: "fig-lit" }));
    }
    // the front rail with the flag's slot in its top
    const railSlot = k.planOutline({ x: fx - FLAG_W / 2 - 0.5, y: FLAG_Y[0] - 0.3, w: FLAG_W + 1, d: FLAG_Y[1] - FLAG_Y[0] + 0.6, r: 0.4 }, floor, P, 3);
    out.push(S(slab(CX0 + PANEL, CX1 - PANEL, FRONT - RAIL, FRONT, z0, floor, 2, 0.4), { tone: "mid", inner: "" }) + L(railSlot, { tone: "lo" }));
  }
  // top board, right panel with its entrance slots, crown
  out.push(S(slab(CX0 + PANEL, CX1 - PANEL, CY0 + PANEL, FRONT, TOP, TOP + BOARD, 2, 0.5), { tone: "mid" }));
  const entrances: string[] = [];
  const panelScrews: k.Flat[] = [];
  for (let s = 1; s <= SHELVES; s++) {
    entrances.push(slot(-52, -34, floorZ(s) + 0.6, floorZ(s) + 5.4, 1.2, onSide(CX1)));
    for (const y of [CY0 + 5, FRONT - 5]) panelScrews.push(at([CX1, y, boardZ(s) + BOARD / 2]));
  }
  out.push(S(slab(CX1 - PANEL, CX1, CY0, FRONT, PLINTH, TOP + BOARD), { tone: "mid", inner: L(k.sideSeam({ x: CX1 - PANEL, y: CY0, w: PANEL, d: FRONT - CY0, r: 0 }, PLINTH + 2, P, 2), { tone: "faint" }) }));
  const dados = Array.from({ length: SHELVES + 1 }, (_, i) => (i === 0 ? TOP : boardZ(i)) + BOARD / 2).map((z) => k.segment([CX1, CY0, z], [CX1, FRONT, z], P));
  out.push(L(dados.join(""), { tone: "faint" }), L(entrances.join(""), { tone: "lo" }), D(panelScrews, { size: 0.45 }));
  // face frame column with a brass tally for every shelf
  out.push(S(slab(FRAME_X, CX1, FRONT, FACE, PLINTH, TOP + BOARD), { tone: "mid" }));
  const frameScrews: k.Flat[] = [];
  for (let s = 1; s <= SHELVES; s++) {
    out.push(tally(`tally-${s}`, (FRAME_X + CX1) / 2, FACE, boardZ(s) + PITCH / 2));
    frameScrews.push(at([(FRAME_X + CX1) / 2, FACE, boardZ(s) + 1.6]));
  }
  out.push(D(frameScrews, { size: 0.45 }));
  // left stile with the depth ruler: a long tick at every shelf floor, short ones between
  out.push(S(slab(CX0, STILE_X, FRONT, FACE, PLINTH, TOP + BOARD), { tone: "mid" }));
  const RULER = { x0: CX0 + 1, x1: STILE_X - 1, z0: PLINTH + 3, z1: TOP + BOARD - 3 };
  out.push(S(slab(RULER.x0, RULER.x1, FACE, FACE + 0.5, RULER.z0, RULER.z1, 2, 0, 0.3), { tone: "lo", crease: "none" }));
  const minor: string[] = [];
  const major: string[] = [];
  for (let s = SHELVES; s >= 1; s--) {
    for (let q = 0; q < 4; q++) {
      const z = floorZ(s) + (q * PITCH) / 4;
      if (z > RULER.z1 - 0.5) continue;
      (q ? minor : major).push(k.segment([RULER.x0, FACE + 0.5, z], [RULER.x0 + (q ? 1.4 : 2.6), FACE + 0.5, z], P));
    }
  }
  out.push(L(minor.join(""), { tone: "lo" }), L(major.join(""), { tone: "mid" }));
  // crown with a blank card holder
  const crown: k.Plan = { x: CX0 - 2, y: CY0 - 2, w: CX1 - CX0 + 4, d: FACE - CY0 + 2, r: 1 };
  out.push(S(k.slabOf(crown, CROWN, CROWN_H, P, 3, 1), { tone: "mid", inner: L(k.sideSeam(crown, CROWN + 2.4, P, 3), { tone: "faint" }) }));
  out.push(L(k.planOutline(k.insetPlan(crown, 5), CROWN + CROWN_H, P, 3), { tone: "faint" }));
  out.push(D(k.corners(crown, 2.6).map(([x, y]) => at([x, y, CROWN + CROWN_H])), { size: 0.45 }));
  const holder = { x0: -70, x1: -52, z0: CROWN + 1.6, z1: CROWN + CROWN_H - 1.6 };
  out.push(S(slab(holder.x0, holder.x1, FACE, FACE + 0.5, holder.z0, holder.z1, 2, 0, 0.3), { tone: "lo", crease: "none" }));
  out.push(
    L(
      [11, 7].map((len, i) => path3([[holder.x0 + 2.5, FACE + 0.5, holder.z1 - 1.3 - i * 1.4], [holder.x0 + 2.5 + len, FACE + 0.5, holder.z1 - 1.3 - i * 1.4]])).join(""),
      { tone: "lo", free: true },
    ),
    D([at([holder.x0 + 1.2, FACE + 0.5, (holder.z0 + holder.z1) / 2]), at([holder.x1 - 1.2, FACE + 0.5, (holder.z0 + holder.z1) / 2])], { size: 0.4 }),
  );

  // the pointer chain, shown on the last step: one lit line from the failing state on shelf 8 back up
  // through an eyelet on every raised flag to the start on shelf 1, with the raised flags outlined bold
  const BOLD = ' style="stroke-width:1.1"';
  const eyes: V3[] = [];
  const bold: string[] = [];
  for (let s = SHELVES; s >= 1; s--) {
    const fx = flagX(s);
    const top = flagZ(s)[1] + RISE;
    eyes.push([fx, CHAIN_Y, floorZ(s) + EYE]);
    const shown = slab(fx - FLAG_W / 2, fx + FLAG_W / 2, FLAG_Y[0], FLAG_Y[1], floorZ(s), top, 2, 0, 0.4);
    bold.push(`<path class="iso-line iso-edge" data-tone="${s === SHELVES ? "hi" : "lit"}"${BOLD} d="${shown.outline}"/>`);
  }
  const chain =
    bold.join("") +
    `<path class="iso-line" data-tone="lit"${BOLD} d="${path3(eyes)}"/>` +
    D(eyes.map(at), { size: 0.9, tone: "hi" });
  out.push(part("chain", chain, { className: "fig-hide" }));

  // ---- lift --------------------------------------------------------------------------------------------
  // the back post is the lead screw that winds the carriage down; the front one is a plain guide
  const post = (y: number, screw: boolean) => {
    const rings: string[] = [];
    if (screw) for (let z = 6; z < YOKE_Z - 1; z += 2.4) rings.push(k.sideArc(POST_X, y, POST_R, z, P, 8));
    else rings.push(k.sideArc(POST_X, y, POST_R, 40, P, 12), k.sideArc(POST_X, y, POST_R, 120, P, 12));
    return (
      S(k.cylinder(POST_X, y, 4, 0, 3, P, 18, 0.4), { tone: "lo" }) +
      D([at([POST_X - 2.8, y, 3]), at([POST_X + 2.8, y, 3])], { size: 0.4 }) +
      S(k.cylinder(POST_X, y, POST_R, 3, YOKE_Z - 3, P, 16), { tone: "mid", inner: L(rings.join(""), { tone: "faint" }) })
    );
  };
  out.push(post(POSTS[0]!, true));
  const f = floorZ(1);
  const carriage: string[] = [];
  for (const [y0, y1] of [
    [POSTS[0]! + POST_R, POSTS[0]! + POST_R + 1.8],
    [POSTS[1]! - POST_R - 1.8, POSTS[1]! - POST_R],
  ] as const) {
    carriage.push(S(slab(POST_X - 3, POST_X + 3, y0, y1, f - 11, f + 1, 2, 0.3), { tone: "mid" }));
  }
  const body = { x0: -18, x1: 1.5, y0: -55, y1: -31 };
  carriage.push(S(slab(body.x0, body.x1, body.y0, body.y1, f - 10, f - 2, 2, 0.4), { tone: "hi", inner: L(k.sideSeam({ x: body.x0, y: body.y0, w: body.x1 - body.x0, d: body.y1 - body.y0, r: 0.4 }, f - 6, P, 2), { tone: "faint" }) }));
  carriage.push(D([-12, -6, 0].map((x) => at([x, body.y1, f - 8])), { size: 0.4 }));
  carriage.push(S(slab(-19.5, 3, -55.5, -30.5, f - 2, f, 2, 0.5), { tone: "hi" }));
  carriage.push(S(slab(-19.5, 3, -55.5, -53.5, f, f + 12, 2, 0.4), { tone: "hi" }));
  carriage.push(D([-15, -2].flatMap((x) => [at([x, -53.5, f + 9.5]), at([x, -53.5, f + 3])]), { size: 0.4 }));
  carriage.push(S(slab(1, 3, -55.5, -30.5, f, f + 3.5, 2, 0.3), { tone: "mid" }));
  const deck = { x0: -14, x1: -2, y0: -50, y1: -36 };
  const deckPlan: k.Plan = { x: deck.x0, y: deck.y0, w: deck.x1 - deck.x0, d: deck.y1 - deck.y0, r: 0.4 };
  carriage.push(
    S(k.slabOf(deckPlan, f, 5, P, 2), { tone: "hi", inner: L(k.sideSeam(deckPlan, f + 1.7, P, 2) + k.sideSeam(deckPlan, f + 3.4, P, 2), { tone: "faint" }) }) +
      L([8, 6, 9].map((len, i) => k.lineOnTop([deck.x0 + 2, deck.y0 + 3 + i * 2.2], [deck.x0 + 2 + len, deck.y0 + 3 + i * 2.2], f + 5, P)).join(""), { tone: "lo", free: true }),
  );
  out.push(part("lift", carriage.join(""), { className: "fig-lit" }));
  out.push(post(POSTS[1]!, false));
  // the yoke ties the post tops to the crown
  out.push(S(slab(CX1 - 5, POST_X + 4, POSTS[0]! - 4, POSTS[1]! + 4, YOKE_Z, YOKE_Z + 5, 2, 0.5, 1), { tone: "mid" }));
  out.push(D([at([POST_X, POSTS[1]!, YOKE_Z + 5]), ...POSTS.map((y) => at([CX1 - 2.5, y + (y < -40 ? 3 : -3), YOKE_Z + 5]))], { size: 0.5 }));
  // the crank that turns the lead screw
  const [hx, hy] = [POST_X, POSTS[0]!];
  out.push(S(k.cylinder(hx, hy, 3.2, YOKE_Z + 5, 2.4, P, 18, 0.3), { tone: "mid" }));
  out.push(S(slab(hx, hx + 12, hy - 1.2, hy + 1.2, YOKE_Z + 7.4, YOKE_Z + 8.8, 2, 0.2, 0.6), { tone: "mid" }));
  out.push(S(k.cylinder(hx + 11, hy, 1.3, YOKE_Z + 8.8, 5, P, 14, 0.2), { tone: "hi", inner: L(k.knurl(hx + 11, hy, 1.3, YOKE_Z + 8.8, YOKE_Z + 13.8, 8, P), { tone: "faint" }) }));
  out.push(D([at([hx, hy, YOKE_Z + 7.4])], { size: 0.5 }));

  // ---- press ---------------------------------------------------------------------------------------------
  out.push(S(slab(PRESS.x0, PRESS.x1, PRESS.y0, PRESS.y1, 0, PRESS.top, 3, 1, 1), { tone: "mid" }));
  out.push(L(slot(PRESS.x0 + 4, PRESS.x1 - 4, 4, PRESS.top - 4, 1.4, onFront(PRESS.y1)), { tone: "lo" }), D([at([PRESS.x1 - 7, PRESS.y1, PRESS.top / 2])], { size: 0.6, tone: "hi" }));
  const base: k.Plan = { x: PRESS.x0 + 1, y: PRESS.y0 + 1, w: PRESS.x1 - PRESS.x0 - 2, d: PRESS.y1 - PRESS.y0 - 2, r: 1 };
  out.push(S(k.slabOf(base, PRESS.top, 4, P, 3, 0.6), { tone: "mid" }));
  const bolts = k.corners(base, 3);
  out.push(L(bolts.map(([x, y]) => k.ring(x, y, 1.6, PRESS.top + 4, P, 14)).join(""), { tone: "lo" }), D(bolts.map(([x, y]) => at([x, y, PRESS.top + 4])), { size: 0.5 }));
  out.push(
    S(k.cylinder(COLUMN[0], COLUMN[1], 4.5, PRESS.top + 4, 58, P, 20), {
      tone: "mid",
      inner: L(k.sideArc(COLUMN[0], COLUMN[1], 4.5, PRESS.top + 8, P, 14) + k.sideArc(COLUMN[0], COLUMN[1], 4.5, PRESS.top + 46, P, 14), { tone: "faint" }),
    }),
  );
  out.push(S(slab(DIE.x0, DIE.x1, DIE.y0, DIE.y1, PRESS.top + 4, DIE_TOP, 2, 0.4), { tone: "mid" }));
  out.push(
    S(slab(DIE.x0 + 1, DIE.x1 - 1, DIE.y0 + 1, DIE.y1 - 1, DIE_TOP, CARD_TOP, 2, 0, 0.2), { tone: "hi", crease: "lo" }) +
      L([7, 9, 5].map((len, i) => k.lineOnTop([DIE.x0 + 3, -41 + i * 2.6], [DIE.x0 + 3 + len, -41 + i * 2.6], CARD_TOP, P)).join(""), { tone: "lo", free: true }),
  );
  const ram = S(k.cylinder(RAM[0], RAM[1], 3.4, STAMP_Z, 3, P, 18, 0.3), { tone: "hi" }) + S(k.cylinder(RAM[0], RAM[1], 2.4, STAMP_Z + 3, 86 - STAMP_Z - 3, P, 16), { tone: "hi" });
  out.push(part("ram", ram));
  out.push(S(k.cylinder(RAM[0], RAM[1], 4, 73, 3, P, 18, 0.3), { tone: "mid" }));
  const head = { x0: PX + 11, x1: PX + 30, y0: -57, y1: -31, z0: 76, z1: 88 };
  out.push(S(slab(head.x0, head.x1, head.y0, head.y1, head.z0, head.z1, 3, 1, 1.2), { tone: "mid", inner: L(k.sideSeam({ x: head.x0, y: head.y0, w: head.x1 - head.x0, d: head.y1 - head.y0, r: 1.2 }, head.z0 + 3, P, 3), { tone: "faint" }) }));
  out.push(D([at([COLUMN[0], COLUMN[1], head.z1]), at([head.x0 + 3, head.y0 + 3, head.z1]), at([head.x0 + 3, head.y1 - 3, head.z1])], { size: 0.5 }));
  out.push(S(slab(head.x0 + 4, head.x0 + 16, head.y1, head.y1 + 0.5, head.z0 + 4.5, head.z1 - 2, 2, 0, 0.3), { tone: "lo", crease: "none" }));
  out.push(L([7, 5].map((len, i) => path3([[head.x0 + 5.6, head.y1 + 0.5, head.z1 - 3.6 - i * 1.6], [head.x0 + 5.6 + len, head.y1 + 0.5, head.z1 - 3.6 - i * 1.6]])).join(""), { tone: "lo", free: true }));
  out.push(S(slab(head.x1, head.x1 + 14, -46, -42, 82, 85, 2, 0.3), { tone: "mid" }));
  out.push(S(k.cylinder(head.x1 + 12, -44, 2.2, 85, 7, P, 16, 0.3), { tone: "hi", inner: L(k.knurl(head.x1 + 12, -44, 2.2, 85, 92, 14, P), { tone: "faint" }) }));

  // ---- bin and chute ---------------------------------------------------------------------------------------
  const { x0: bx0, x1: bx1, y0: by0, y1: by1, h: bh, wall } = BIN;
  out.push(S(slab(bx0, bx1, by0, by0 + wall, 0, bh, 2, 0.3), { tone: "mid" }));
  out.push(S(slab(bx0, bx0 + wall, by0 + wall, by1 - wall, 0, bh, 2, 0.3), { tone: "mid" }));
  const pile =
    S(slab(bx0 + 2, bx1 - 2, by0 + 2, by1 - 2, 0, 7, 2, 0, 0.6), { tone: "hi" }) +
    S(para([bx0 + 6, -49, 7], [12, 0, 0], [0, 9, 1.2], [0, 0, 0.6]), { tone: "hi", crease: "lo" }) +
    S(para([bx0 + 11, -42, 7], [11, -1.5, 0], [1.2, 9, 0.8], [0, 0, 0.6]), { tone: "hi", crease: "lo" });
  out.push(part("pile", pile, { className: "fig-hide" }));
  const chuteBottom = (x: number) => DIE_TOP - 1.2 + (CHUTE_RUN[2] * (x - DIE.x1)) / CHUTE_RUN[0];
  out.push(S(slab(DIE.x1 + 17.4, DIE.x1 + 18.6, -41, -36, 0, chuteBottom(DIE.x1 + 18.6), 2, 0.2, 0.2), { tone: "lo" }));
  out.push(S(para([DIE.x1, -44, DIE_TOP - 1.2], CHUTE_RUN, [0, 11, 0], [0, 0, 1.2]), { tone: "mid" }));
  out.push(S(para([DIE.x1, -44, DIE_TOP], CHUTE_RUN, [0, 1, 0], [0, 0, 4.5]), { tone: "mid" }));
  out.push(S(para([DIE.x1, -34, DIE_TOP], CHUTE_RUN, [0, 1, 0], [0, 0, 4.5]), { tone: "mid" }));
  out.push(S(slab(bx1 - wall, bx1, by0 + wall, by1 - wall, 0, bh, 2, 0.3), { tone: "mid" }));
  out.push(S(slab(bx1, bx1 + 1.5, -44, -38, bh - 6, bh - 4, 2, 0.2), { tone: "mid" }));
  out.push(S(slab(bx0, bx1, by1 - wall, by1, 0, bh, 2, 0.3), { tone: "mid" }));
  out.push(tally("bin", (bx0 + bx1) / 2, by1, 10));

  // ---- the bench in front of the press: blank cards waiting to be stamped, the ink pad, its lid ------------
  const TRAY = { x0: PX, x1: PX + 22, y0: -21, y1: -9, h: 3.2, wall: 0.8 };
  const tw = TRAY.wall;
  out.push(S(slab(TRAY.x0, TRAY.x1, TRAY.y0, TRAY.y1, 0, tw, 2, 0, 0.6), { tone: "lo" }));
  out.push(S(slab(TRAY.x0, TRAY.x1, TRAY.y0, TRAY.y0 + tw, tw, TRAY.h, 2, 0.2), { tone: "mid" }));
  out.push(S(slab(TRAY.x0, TRAY.x0 + tw, TRAY.y0 + tw, TRAY.y1 - tw, tw, TRAY.h, 2, 0.2), { tone: "mid" }));
  const blanks: k.Plan = { x: TRAY.x0 + tw + 0.6, y: TRAY.y0 + tw + 0.6, w: TRAY.x1 - TRAY.x0 - 2 * tw - 1.2, d: TRAY.y1 - TRAY.y0 - 2 * tw - 1.2, r: 0.4 };
  out.push(S(k.slabOf(blanks, tw, TRAY.h + 0.6 - tw, P, 2), { tone: "hi", inner: L(k.sideSeam(blanks, tw + 1, P, 2) + k.sideSeam(blanks, tw + 2, P, 2), { tone: "faint" }) }));
  out.push(S(slab(TRAY.x1 - tw, TRAY.x1, TRAY.y0 + tw, TRAY.y1 - tw, tw, TRAY.h, 2, 0.2), { tone: "mid" }));
  out.push(S(slab(TRAY.x0, TRAY.x1, TRAY.y1 - tw, TRAY.y1, tw, TRAY.h, 2, 0.2), { tone: "mid" }));
  const PAD = { x0: PX + 26, x1: PX + 40, y0: -20, y1: -10, h: 2.2 };
  const tin: k.Plan = { x: PAD.x0, y: PAD.y0, w: PAD.x1 - PAD.x0, d: PAD.y1 - PAD.y0, r: 1.2 };
  out.push(S(k.slabOf(tin, 0, PAD.h, P, 4, 0.4), { tone: "mid" }));
  const felt = k.insetPlan(tin, 1.4);
  out.push(S(k.slabOf(felt, PAD.h, 0.4, P, 3), { tone: "lo", crease: "none" }));
  out.push(D(k.dotGrid(felt.x + 1.2, felt.y + 1.2, 9, 6, 1.2, PAD.h + 0.4, P), { size: 0.3, tone: "lo" }));
  const lid: k.Plan = { x: PAD.x1 + 2, y: PAD.y0, w: PAD.x1 - PAD.x0, d: PAD.y1 - PAD.y0, r: 1.2 };
  out.push(S(k.slabOf(lid, 0, 1, P, 4, 0.4), { tone: "mid" }), L(k.planOutline(k.insetPlan(lid, 1.6), 1, P, 4), { tone: "faint" }));
  const LABEL: k.Plan = { x: PX + 58, y: -15, w: 12, d: 9, r: 1 };
  out.push(S(k.slabOf(LABEL, 0, 0.8, P, 3), { tone: "lo", crease: "none" }));
  out.push(L([7, 5, 6].map((len, i) => k.lineOnTop([LABEL.x + 2, LABEL.y + 2.4 + i * 2.2], [LABEL.x + 2 + len, LABEL.y + 2.4 + i * 2.2], 0.8, P)).join(""), { tone: "lo", free: true }));
  out.push(D([at([LABEL.x + LABEL.w - 1.8, LABEL.y + 2, 0.8]), at([LABEL.x + LABEL.w - 1.8, LABEL.y + LABEL.d - 2, 0.8])], { size: 0.42 }));

  const svg = k.figureSvg({ width: W, height: H, label: inTerms(WORDS.drawing(SHELVES, LEVELS[SHELVES - 1]!.level), DEFAULT_TERMS), body: out.join("") });
  return artOf(svg, P);
}

/** Andrew's monotone chain. */
function convexHull(points: k.Flat[]): k.Flat[] {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: k.Flat, a: k.Flat, b: k.Flat) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: k.Flat[] = [];
  for (const p of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2]!, lower[lower.length - 1]!, p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper: k.Flat[] = [];
  for (const p of [...sorted].reverse()) {
    while (upper.length >= 2 && cross(upper[upper.length - 2]!, upper[upper.length - 1]!, p) <= 0) upper.pop();
    upper.push(p);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

/**
 * Fig 1 · lease: the lease bench, drawn once at rest (the Init state) with the vendored kit.
 * scripts/build-figures.ts writes it to lease.art.ts. Parts list and state mapping: model.ts.
 *
 * Painter's order is planned by hand, back to front, from each moving part's whole envelope:
 *   base · lock server deck · node 1 · lock server tower · node 2 · track 1 · timer · both pockets' backs ·
 *   track 2 · inlet deck with its dock slots · left gate posts · CARTRIDGES · shutters, right posts and
 *   gate heads, reader heads, transfer bar 1, pocket fronts · printer body, window, alarm, roll, paper
 *   guide, PAPER STRIP (clipped at its slot), tear bar, transfer bar 2.
 * A cartridge keeps that one slot for its whole travel: whatever is drawn after it is either in front
 * of it in every pose (right walls, gate heads, pocket fronts) or never overlaps it on screen.
 */
import { artOf, k, part, textSlot } from "../build/helpers.ts";
import type { FigureArt } from "../runtime/types.ts";
import { BED_TOP, CART_LEN, CLOCK_STEP, CRADLE_Y, HOLDER_SHIFT, NODE_X, NODES, NOTCH, POCKET_SIDE, ROWS, type NodeId } from "./layout.ts";
import { WORDS } from "./model.ts";

const W = 600;
const H = 520;
const AZIMUTH = 60;

type P3 = [number, number, number];
type P2 = [number, number];

// ---------------------------------------------------------------------------
// World plan (see layout.ts for what the model shares)
// ---------------------------------------------------------------------------

const PLATE: k.Plan = { x: -86, y: -110, w: 172, d: 218, r: 10 };
const PLATE_H = 10;
const FOOT_H = 5;

/** Lock server tower: front face at y = -62. */
const LS = { x0: -22, x1: 22, y0: -98, y1: -62, z0: 5, z1: 98 };
/** Node console: front face at y = -54, flat top at z = 42 from y = -93 to -67, sloped panel down to z = 28. */
const NODE = { y0: -93, y1: -54, half: 23, top: 42, slopeY: -67, slopeZ: 28 };
/** Track bed from the node's front face to the printer's inlet deck. */
const BED = { y0: -54, y1: 30, half: 10, z0: 11 };
const CART_HALF = 8;
const CART_H = 12;
const DECK = { x0: -66, x1: 66, y0: 30, y1: 56, z1: 14, dockY1: 52.5 };
const BODY = { x0: -30, x1: 30, y0: 56, y1: 94, z1: 22 };
/** Paper strip: rises out of a slot in the body's top; its top edge sits a little out of the slot at rest. */
const PAPER = { half: 10.5, y0: 84.2, y1: 84.8, lead: BODY.z1 + 4 };
const CART_Z0 = BED_TOP;
const CART_Z1 = CART_Z0 + CART_H;
const T0 = -2 * CLOCK_STEP;

// ---------------------------------------------------------------------------
// Camera and small helpers
// ---------------------------------------------------------------------------

const P = k.fitProjection(
  [
    ...k.boxCorners(PLATE, -PLATE_H - FOOT_H, 0),
    [0, -80, 121],
    [-24, -100, 102],
    [24, -60, 102],
    [-67, 30, 46],
    [67, 34, 46],
    [-64, -79, 68],
    [0, PAPER.y1, PAPER.lead + ROWS * NOTCH],
  ],
  W,
  H,
  { pad: 30, azimuth: AZIMUTH },
);
const { sinA, cosA, sinE, cosE } = k.cameraOf(P);
const VIEW: P3 = [cosA * cosE, sinA * cosE, sinE];
const at = (p: P3): k.Flat => k.iso(p, P);
const S = k.solidSvg;
const L = k.lineSvg;
const D = (points: P3[], size = 0.5, tone: k.Tone = "mid") => k.dotsSvg(points.map((p) => at(p)), { size, tone });
const box = ([x0, y0, z0]: P3, [x1, y1, z1]: P3, r = 1, steps = 3, bevel = 0) => k.slabOf({ x: x0, y: y0, w: x1 - x0, d: y1 - y0, r }, z0, z1 - z0, P, steps, bevel);
const plan = (x0: number, y0: number, x1: number, y1: number, r = 1): k.Plan => ({ x: x0, y: y0, w: x1 - x0, d: y1 - y0, r });
/** A +y face at `y` as a 2D plane: local (x, -z). */
const faceY = (y: number) => k.sideMatrix([0, y], 0, P, "left");
/** A +x face at `x` as a 2D plane: local (-y, -z). */
const faceX = (x: number) => k.sideMatrix([x, 0], 0, P, "right");
/** A rounded rectangle in a face plane, local coordinates (u across, z up). */
const flat = (u0: number, z0: number, u1: number, z1: number, r: number, steps = 4) => k.pathOf(k.roundedPlan({ x: u0, y: z0, w: u1 - u0, d: z1 - z0, r }, steps).map(([u, z]) => [u, -z] as k.Flat), true);
const dot3 = (a: P3, b: P3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const byDepth = (points: k.Plane[]) => [...points].sort((a, b) => k.depthOf([a[0], a[1], 0], P) - k.depthOf([b[0], b[1], 0], P));

function hull(points: k.Flat[]): k.Flat[] {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: k.Flat, a: k.Flat, b: k.Flat) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: k.Flat[] = [];
  for (const point of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2]!, lower[lower.length - 1]!, point) <= 0) lower.pop();
    lower.push(point);
  }
  const upper: k.Flat[] = [];
  for (let index = sorted.length - 1; index >= 0; index--) {
    const point = sorted[index]!;
    while (upper.length >= 2 && cross(upper[upper.length - 2]!, upper[upper.length - 1]!, point) <= 0) upper.pop();
    upper.push(point);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

/** Kit tone for a face normal: a top when it faces up, else one of the four side shades by the kit's light. */
function toneOf(n: P3): number | "top" {
  if (n[2] > 0.7) return "top";
  const h = Math.hypot(n[0], n[1]) || 1;
  const lit = ((n[0] / h) * -sinA + (n[1] / h) * cosA + 1) / 2 + Math.max(0, n[2]) * 0.5;
  return Math.max(0, Math.min(3, Math.floor(lit * 4)));
}

/**
 * A convex prism along x or y (the kit's own solids only extrude along z): `poly` is the cross-section
 * in (y, z) for "x" or (x, z) for "y". Used for the sloped console bodies, the paper roll, knobs and lenses.
 */
function prism(axis: "x" | "y", poly: P2[], a0: number, a1: number): k.SolidPaths {
  const area = poly.reduce((sum, [u, v], index) => {
    const [u2, v2] = poly[(index + 1) % poly.length]!;
    return sum + u * v2 - u2 * v;
  }, 0);
  const ring = area > 0 ? poly : [...poly].reverse();
  const n = ring.length;
  const world = (a: number, [u, v]: P2): P3 => (axis === "x" ? [a, u, v] : [u, a, v]);
  const lift = ([nu, nv]: P2): P3 => (axis === "x" ? [0, nu, nv] : [nu, 0, nv]);
  const capNormal: P3 = axis === "x" ? [1, 0, 0] : [0, 1, 0];
  const nearIsHigh = dot3(capNormal, VIEW) > 0;
  const [nearA, farA] = nearIsHigh ? [a1, a0] : [a0, a1];
  const near = ring.map((p) => at(world(nearA, p)));
  const far = ring.map((p) => at(world(farA, p)));
  const normals = ring.map(([u, v], index) => {
    const [u2, v2] = ring[(index + 1) % n]!;
    const length = Math.hypot(u2 - u, v2 - v) || 1;
    return lift([(v2 - v) / length, -(u2 - u) / length]);
  });
  const facing = normals.map((normal) => dot3(normal, VIEW) > 1e-9);
  const buckets: string[][] = [[], [], [], []];
  const tops: string[] = [];
  const put = (normal: P3, d: string) => {
    const tone = toneOf(normal);
    if (tone === "top") tops.push(d);
    else buckets[tone]!.push(d);
  };
  const crease: string[] = [];
  for (let index = 0; index < n; index++) {
    if (!facing[index]) continue;
    const next = (index + 1) % n;
    put(normals[index]!, k.pathOf([near[index]!, near[next]!, far[next]!, far[index]!], true));
    crease.push(k.pathOf([near[index]!, near[next]!]));
    const previous = (index + n - 1) % n;
    if (facing[previous] && dot3(normals[previous]!, normals[index]!) < Math.cos((28 * Math.PI) / 180)) crease.push(k.pathOf([near[index]!, far[index]!]));
  }
  put(nearIsHigh ? capNormal : [-capNormal[0], -capNormal[1], -capNormal[2]], k.pathOf(near, true));
  const outline = hull([...near, ...far]);
  return { fill: k.pathOf(outline, true), outline: k.pathOf(outline, true), crease: crease.join(""), top: tops.join(""), shades: buckets.map((list) => list.join("")) };
}

const circle = (cu: number, cv: number, r: number, steps = 16): P2[] => Array.from({ length: steps }, (_, index) => [cu + r * Math.cos((index / steps) * Math.PI * 2), cv + r * Math.sin((index / steps) * Math.PI * 2)] as P2);

let clips = 0;
/**
 * A rectangular opening in a +y face at `y`, `depth` deep: floor and left wall shaded by facing, a
 * darker back, everything clipped to the opening; `back` is drawn in the back plane (digits).
 */
function recess({ x0, x1, z0, z1, r, depth }: { x0: number; x1: number; z0: number; z1: number; r: number; depth: number }, y: number, back = "", tone: k.Tone = "lo"): string {
  const id = `lease-clip-${clips++}`;
  const ring = k.roundedPlan({ x: x0, y: z0, w: x1 - x0, d: z1 - z0, r }, 4);
  const cx = (x0 + x1) / 2;
  const cz = (z0 + z1) / 2;
  const floors: string[] = [];
  const sides: string[][] = [[], [], [], []];
  ring.forEach(([ax, az], index) => {
    const [bx, bz] = ring[(index + 1) % ring.length]!;
    const length = Math.hypot(bx - ax, bz - az) || 1;
    let [nx, nz] = [(bz - az) / length, -(bx - ax) / length];
    if (nx * (cx - (ax + bx) / 2) + nz * (cz - (az + bz) / 2) < 0) [nx, nz] = [-nx, -nz];
    if (nx <= 0 && nz <= 0) return;
    const quad = k.pathOf([at([ax, y, az]), at([bx, y, bz]), at([bx, y - depth, bz]), at([ax, y - depth, az])], true);
    if (nz >= nx) floors.push(quad);
    else sides[Math.min(3, Math.max(0, Math.floor(((nx * -sinA + 1) / 2) * 4)))]!.push(quad);
  });
  const shape = flat(x0, z0, x1, z1, r);
  return [
    `<clipPath id="${id}"><path transform="${faceY(y)}" d="${shape}"/></clipPath>`,
    `<g clip-path="url(#${id})">`,
    `<g transform="${faceY(y - depth)}"><path class="iso-shade" data-shade="0" d="${shape}"/></g>`,
    back,
    `<path class="iso-top" d="${floors.join("")}"/>`,
    ...sides.map((d, shade) => (d.length ? `<path class="iso-shade" data-shade="${shade}" d="${d.join("")}"/>` : "")),
    `</g>`,
    `<g transform="${faceY(y)}">${L(shape, { tone })}</g>`,
  ].join("");
}

/** Closed slots (vents) in a face plane: no ends, so nothing can float. */
const slotsY = (y: number, us: number[], z0: number, z1: number, half = 0.7) => `<g transform="${faceY(y)}">${L(us.map((u) => flat(u - half, z0, u + half, z1, half, 3)).join(""), { tone: "faint" })}</g>`;
const slotsX = (x: number, ys: number[], z0: number, z1: number, half = 0.7) => `<g transform="${faceX(x)}">${L(ys.map((y) => flat(-y - half, z0, -y + half, z1, half, 3)).join(""), { tone: "faint" })}</g>`;
const range = (from: number, to: number, step: number) => Array.from({ length: Math.floor((to - from) / step + 1e-9) + 1 }, (_, index) => from + index * step);
/** Digits in a +y face plane at `y`, centred on x, baseline at z. */
const digitsY = (id: string, y: number, x: number, z: number, size: number) => textSlot(id, faceY(y), "", { size, anchor: "middle", x, y: -z, tone: "hi" });

// ---------------------------------------------------------------------------
// Base
// ---------------------------------------------------------------------------

function base(): string {
  const out = [`<path class="iso-halo" d="${k.haloOf(PLATE, -PLATE_H - FOOT_H, PLATE_H, P)}"/>`];
  for (const [x, y] of byDepth(k.corners(PLATE, 22))) {
    out.push(S(k.cylinder(x, y, 7, -PLATE_H - FOOT_H, 1.6, P, 20), { tone: "lo" }));
    out.push(S(k.cylinder(x, y, 5.4, -PLATE_H - FOOT_H + 1.6, FOOT_H - 1.6, P, 20), { tone: "mid" }));
  }
  out.push(S(k.slabOf(PLATE, -PLATE_H, PLATE_H, P, 8, 1.6), { tone: "mid" }));
  out.push(L(k.planOutline(k.insetPlan(PLATE, 5), 0, P), { tone: "lo" }));
  const screws = k.corners(PLATE, 10);
  out.push(L(screws.map(([x, y]) => k.ring(x, y, 2.2, 0, P, 16)).join(""), { tone: "lo" }));
  out.push(k.dotsSvg(screws.map(([x, y]) => at([x, y, 0])), { size: 0.5 }));
  const strip = plan(PLATE.x + 14, PLATE.y + PLATE.d - 15, -36, PLATE.y + PLATE.d - 8);
  out.push(S(k.slabOf(strip, 0, 0.6, P, 3), { tone: "lo", crease: "none" }));
  const ticks = k.topTicks(strip.x + 4, strip.x + strip.w - 4, 4, 5, strip.y + 0.8, 0.6, [2, 3.6], P);
  out.push(L(ticks.minor, { tone: "lo" }), L(ticks.major, { tone: "mid" }));
  const label = plan(36, PLATE.y + PLATE.d - 19, PLATE.x + PLATE.w - 14, PLATE.y + PLATE.d - 9, 1.2);
  out.push(S(k.slabOf(label, 0, 0.8, P, 3), { tone: "lo", crease: "none" }));
  out.push(L(k.planOutline(k.insetPlan(label, 1.4), 0.8, P, 3), { tone: "faint" }));
  out.push(L([12, 22, 17].map((length, row) => k.lineOnTop([label.x + 4.5, label.y + 3 + row * 2.2], [label.x + 4.5 + length, label.y + 3 + row * 2.2], 0.8, P)).join(""), { tone: "lo", free: true }));
  out.push(D([[label.x + label.w - 4, label.y + 3, 0.8], [label.x + label.w - 4, label.y + label.d - 3, 0.8]], 0.42));
  return out.join("");
}

// ---------------------------------------------------------------------------
// Lock server: a take-a-number ticket dispenser with a token window and a holder register
// ---------------------------------------------------------------------------

function lockServerDeck(): string {
  const deck = plan(-27, -104, 27, -58, 3);
  return `<path class="iso-halo" d="${k.haloOf(deck, 0, 8, P)}"/>` + S(k.slabOf(deck, 0, 5, P, 4, 0.8), { tone: "lo" }) + D(k.corners(deck, 4).map(([x, y]) => [x, y, 5] as P3), 0.45);
}

function lockServer(): string {
  const out: string[] = [];
  const body = plan(LS.x0, LS.y0, LS.x1, LS.y1, 4);
  const seams = L(k.sideSeam(body, 32, P, 6) + k.sideSeam(body, 68, P, 6), { tone: "faint" });
  out.push(S(k.slabOf(body, LS.z0, LS.z1 - LS.z0, P, 6, 1.2), { tone: "mid", inner: seams }));
  out.push(slotsX(LS.x1, range(-93, -70, 3.2), 12, 26));
  out.push(slotsX(LS.x1, range(-93, -70, 3.2), 76, 90));
  // Front: the door panel with its screws.
  out.push(`<g transform="${faceY(LS.y1)}">${L(flat(-18, 9, 18, 30, 2), { tone: "faint" })}</g>`);
  out.push(D([[-15.5, LS.y1, 27.5], [15.5, LS.y1, 27.5], [-15.5, LS.y1, 11.5], [15.5, LS.y1, 11.5]], 0.45));
  // Token window: the last token issued.
  out.push(recess({ x0: -14, x1: 14, z0: 72, z1: 90, r: 2, depth: 2.5 }, LS.y1, digitsY("token-digit", LS.y1 - 2.5, 0, 75.4, 17)));
  out.push(S(box([-17, LS.y1, 93], [17, LS.y1 + 5, 95.5], 1, 3, 0.5), { tone: "mid" }));
  // Ticket mouth with the next ticket's tongue and its perforation.
  out.push(recess({ x0: -11, x1: 11, z0: 58.5, z1: 63.5, r: 1.6, depth: 3 }, LS.y1));
  out.push(S(box([-8, LS.y1 - 1, 60.4], [8, LS.y1 + 10, 61], 0.6, 2), { tone: "hi", crease: "lo" }));
  out.push(D(range(-6.4, 6.4, 1.6).map((x) => [x, LS.y1 + 5, 61] as P3), 0.32, "lo"));
  // Holder register: a slot, three detents (node 1, nobody, node 2) and the slider.
  out.push(recess({ x0: -20, x1: 20, z0: 46, z1: 50, r: 2, depth: 2 }, LS.y1));
  out.push(D([-HOLDER_SHIFT, 0, HOLDER_SHIFT].map((x) => [x, LS.y1, 43.6] as P3), 0.6, "hi"));
  out.push(
    part(
      "holder",
      S(box([-5, LS.y1, 44.6], [5, LS.y1 + 5, 51.4], 1.5, 3, 0.4), { tone: "hi", crease: "lo" }) + L(k.segment([0, LS.y1 + 5, 44.6], [0, LS.y1 + 5, 51.4], P), { tone: "hi" }),
    ),
  );
  // Cap and the ticket spool on top.
  const cap = plan(-24, -100, 24, -60, 5);
  out.push(S(k.slabOf(cap, LS.z1, 4, P, 6, 0.8), { tone: "lo" }));
  out.push(D(k.corners(cap, 4).map(([x, y]) => [x, y, LS.z1 + 4] as P3), 0.45));
  const spool: P2 = [0, -80];
  out.push(S(k.cylinder(spool[0], spool[1], 13, LS.z1 + 4, 14, P, 20, 0.6), { tone: "hi", inner: L(k.sideArc(spool[0], spool[1], 13, LS.z1 + 9, P, 20) + k.sideArc(spool[0], spool[1], 13, LS.z1 + 13, P, 20), { tone: "faint" }) }));
  out.push(L(k.ring(spool[0], spool[1], 8, LS.z1 + 18, P, 20), { tone: "faint" }));
  out.push(S(k.cylinder(spool[0], spool[1], 4.5, LS.z1 + 18, 4, P, 18), { tone: "mid", inner: L(k.knurl(spool[0], spool[1], 4.5, LS.z1 + 18, LS.z1 + 22, 22, P), { tone: "lo" }) }));
  out.push(D([[spool[0], spool[1], LS.z1 + 22]], 0.55, "hi"));
  return out.join("");
}

// ---------------------------------------------------------------------------
// Node consoles: identical, translated
// ---------------------------------------------------------------------------

function node(id: NodeId): string {
  const c = NODE_X[id];
  const out: string[] = [];
  const plinth = plan(c - 25, NODE.y0 - 3, c + 25, NODE.y1 + 3, 2.5);
  out.push(`<path class="iso-halo" d="${k.haloOf(plinth, 0, 10, P)}"/>`);
  out.push(S(k.slabOf(plinth, 0, 4, P, 4, 0.6), { tone: "lo" }));
  const x0 = c - NODE.half;
  const x1 = c + NODE.half;
  const section: P2[] = [[NODE.y0, 4], [NODE.y1, 4], [NODE.y1, NODE.slopeZ], [NODE.slopeY, NODE.top], [NODE.y0, NODE.top]];
  out.push(S(prism("x", section, x0, x1), { tone: "mid" }));
  // Sloped panel: an inset panel line and three grille slots, all closed.
  const slope = (u: number, s: number): P3 => [u, NODE.y1 + (NODE.slopeY - NODE.y1) * s, NODE.slopeZ + (NODE.top - NODE.slopeZ) * s];
  out.push(L(k.pathOf([slope(x0 + 3, 0.18), slope(x1 - 3, 0.18), slope(x1 - 3, 0.82), slope(x0 + 3, 0.82)].map(at), true), { tone: "faint" }));
  out.push(L([0, 1, 2].map((row) => k.pathOf([slope(c - 12, 0.32 + row * 0.16), slope(c + 12, 0.32 + row * 0.16), slope(c + 12, 0.36 + row * 0.16), slope(c - 12, 0.36 + row * 0.16)].map(at), true)).join(""), { tone: "faint" }));
  // Front: the launch port the cartridge leaves through, and a key switch.
  out.push(recess({ x0: c - 11, x1: c + 11, z0: BED_TOP, z1: CART_Z1 + 2.5, r: 1.6, depth: 4 }, NODE.y1));
  out.push(S(prism("y", circle(c + 17, 20, 3.2), NODE.y1, NODE.y1 + 2.6), { tone: "mid" }));
  out.push(`<g transform="${faceY(NODE.y1 + 2.6)}">${L(flat(c + 16.5, 18.3, c + 17.5, 21.7, 0.5, 2), { tone: "lo" })}</g>`);
  out.push(D([[c - 20, NODE.y1, 7], [c + 20, NODE.y1, 7]], 0.45));
  out.push(slotsX(x1, range(-89, -60, 3.2), 9, 21));
  // Top: the ticket clip (back plate, the ticket, front plate) and the lamp.
  const clip = { x0: c - 18, x1: c - 2 };
  out.push(S(box([clip.x0, -84, NODE.top], [clip.x1, -80.5, NODE.top + 14], 0.8, 2, 0.3), { tone: "mid" }));
  const ticket =
    S(box([clip.x0 + 1, -80.4, NODE.top], [clip.x1 - 1, -79.2, NODE.top + 13.5], 0.3, 2), { tone: "hi", crease: "lo" }) +
    digitsY(`ticket-${id}-digit`, -79.2, c - 10, NODE.top + 3.8, 11.5);
  out.push(part(`ticket-${id}`, ticket));
  out.push(S(box([clip.x0, -79.2, NODE.top], [clip.x1, -76.4, NODE.top + 14], 0.8, 2, 0.3), { tone: "mid" }));
  out.push(D([[clip.x0 + 2, -76.4, NODE.top + 11.5], [clip.x1 - 2, -76.4, NODE.top + 11.5], [clip.x0 + 2, -76.4, NODE.top + 2.5], [clip.x1 - 2, -76.4, NODE.top + 2.5]], 0.42));
  const lamp: P2 = [c + 12, -80];
  out.push(L(k.ring(lamp[0], lamp[1], 5.8, NODE.top, P, 24), { tone: "lo" }));
  out.push(S(k.cylinder(lamp[0], lamp[1], 4.2, NODE.top, 3.4, P, 20, 0.5), { tone: "hi", crease: "lo" }));
  out.push(part(`lamp-${id}`, k.dotsSvg([at([lamp[0], lamp[1], NODE.top + 3.4])], { size: 2.6, tone: "hi" }) + L(k.ring(lamp[0], lamp[1], 3.1, NODE.top + 3.4, P, 20), { tone: "hi" }), { className: "fig-hide" }));
  out.push(D([[c - 20, NODE.y0 + 3, NODE.top], [c + 20, NODE.y0 + 3, NODE.top]], 0.45));
  return out.join("");
}

// ---------------------------------------------------------------------------
// Tracks, reject pockets (fixed spec only), cartridges
// ---------------------------------------------------------------------------

function track(id: NodeId): string {
  const c = NODE_X[id];
  const out: string[] = [];
  for (const y of [-30, 14]) out.push(S(box([c - 8, y, 0], [c + 8, y + 3, BED.z0], 0.6, 2), { tone: "mid" }));
  out.push(S(box([c - BED.half, BED.y0, BED.z0], [c + BED.half, BED.y1, BED_TOP], 1, 3, 0.5), { tone: "mid" }));
  out.push(L(k.lineOnTop([c, BED.y0], [c, BED.y1], BED_TOP, P), { tone: "faint" }));
  out.push(D(range(-44, 24, 12).flatMap((y) => [[c - 8.6, y, BED_TOP], [c + 8.6, y, BED_TOP]] as P3[]), 0.4));
  out.push(S(box([c - 7, BED.y0, BED_TOP], [c + 7, BED.y0 + 3.5, BED_TOP + 4], 1, 3, 0.3), { tone: "lo" }));
  return out.join("");
}

/**
 * The reject pocket beside node `id`'s track, at bed height, inward (between the tracks). Its walls that
 * are nearer the viewer than a cartridge lying in it (the front wall; for node 1 also the inner wall) are
 * a separate part drawn after the cartridges. The walls stand 2 units off the bed, and the front wall stops
 * 8 short of it, so neither ever meets a cartridge on the track or at the dock.
 */
function pocket(id: NodeId, half: "back" | "front"): string {
  const c = NODE_X[id];
  const s = POCKET_SIDE[id];
  const edge = c + s * BED.half;
  const wallFrom = edge + s * 2;
  const outer = c + s * 36;
  const stop = c + s * 18;
  const y0 = 4;
  const y1 = 29.5;
  const top = BED_TOP + 3;
  const [x0, x1] = s < 0 ? [outer, edge] : [edge, outer];
  const wall = (ring: P2[]) => S(k.extrude(ring, BED_TOP, top - BED_TOP, P, { convex: false }), { tone: "mid" });
  const side = (a: number, b: number): [number, number] => (a < b ? [a, b] : [b, a]);
  if (half === "back") {
    const floor = S(box([x0, y0, BED.z0], [x1, y1, BED_TOP], 1, 3, 0.4), { tone: "mid" });
    const [b0, b1] = side(wallFrom, outer);
    const walls =
      s > 0
        ? S(box([b0, y0, BED_TOP], [b1, y0 + 2, top], 0.5, 2), { tone: "mid" })
        : wall([[outer, y0], [wallFrom, y0], [wallFrom, y0 + 2], [outer + 2, y0 + 2], [outer + 2, y1 - 2], [outer, y1 - 2]]);
    return part(`pocket-${id}-back`, floor + walls + D([[c + s * 22, y0 + 5, BED_TOP], [c + s * 22, y1 - 6, BED_TOP]], 0.42), { className: "fig-hide" });
  }
  const [f0, f1] = side(stop, outer);
  const front = s > 0 ? wall([[outer - 2, y0 + 2], [outer, y0 + 2], [outer, y1], [stop, y1], [stop, y1 - 2], [outer - 2, y1 - 2]]) : S(box([f0, y1 - 2, BED_TOP], [f1, y1, top], 0.5, 2), { tone: "mid" });
  return part(`pocket-${id}-front`, front, { className: "fig-hide" });
}

function cartridge(id: NodeId): string {
  const c = NODE_X[id];
  const y0 = CRADLE_Y - CART_LEN / 2;
  const y1 = CRADLE_Y + CART_LEN / 2;
  const lit = id === "n1";
  const out = [
    S(box([c - CART_HALF, y0, CART_Z0], [c + CART_HALF, y1, CART_Z1], 1.8, 4, 0.6), { tone: "hi", lit, crease: "lo" }),
    S(box([c - 4.5, y0 + 4, CART_Z1], [c + 4.5, y0 + 11, CART_Z1 + 2], 1.2, 3, 0.3), { tone: "hi", lit, crease: "lo" }),
    L(k.planOutline(plan(c - 6, y1 - 5.5, c + 6, y1 - 2, 0.8), CART_Z1, P, 3), { tone: "lo" }),
    `<g transform="${faceY(y1)}">${L(flat(c - 5.6, CART_Z0 + 1.4, c + 5.6, CART_Z1 - 1.4, 0.9), { tone: "lo" })}</g>`,
    digitsY(`cart-${id}-digit`, y1, c, CART_Z0 + 2.8, 10.5),
    D([[c - 6, y0 + 1.8, CART_Z1], [c + 6, y0 + 1.8, CART_Z1]], 0.42),
  ];
  return part(`cart-${id}`, out.join(""));
}

// ---------------------------------------------------------------------------
// Lease timer: ruled 0 to 4, a stop pin (expires) and a cursor (clock) in two lanes
// ---------------------------------------------------------------------------

function timer(): string {
  const out: string[] = [];
  const bed = plan(-40, -32, 40, 4, 3);
  out.push(`<path class="iso-halo" d="${k.haloOf(bed, 0, 6, P)}"/>`);
  out.push(S(k.slabOf(bed, 0, 4, P, 4, 0.8), { tone: "lo" }));
  out.push(S(box([-40, -29, 4], [-36, -7, 11], 1, 3, 0.4), { tone: "mid" }));
  out.push(D([[-38, -26, 11], [-38, -10, 11]], 0.42));
  out.push(S(box([-36, -25.5, 4], [36, -21.5, 7], 1, 2), { tone: "mid" }));
  out.push(S(box([-36, -14, 4], [36, -10, 7], 1, 2), { tone: "mid" }));
  const strip = plan(-36, -5, 36, 2, 0.8);
  out.push(S(k.slabOf(strip, 4, 0.6, P, 3), { tone: "lo", crease: "none" }));
  const ticks = k.topTicks(T0 - 0.5, -T0 + 0.5, CLOCK_STEP / 4, 4, strip.y + 0.6, 4.6, [2, 4.4], P);
  out.push(L(ticks.minor, { tone: "lo" }), L(ticks.major, { tone: "mid" }));
  // Stop pin (expires), drawn at 0.
  out.push(
    part(
      "stop",
      S(box([T0 - 3.5, -27, 7], [T0 + 3.5, -20, 10], 1.2, 3, 0.3), { tone: "mid" }) +
        S(k.cylinder(T0, -23.5, 2.3, 10, 12, P, 16), { tone: "hi", crease: "lo" }) +
        S(k.cylinder(T0, -23.5, 3.1, 22, 2, P, 16, 0.3), { tone: "hi", crease: "lo" }),
    ),
  );
  // Cursor (clock), drawn at 0: a carriage on the front rail, a knurled knob and an index pointer over the ruler.
  out.push(
    part(
      "cursor",
      S(box([T0 - 6, -16.5, 7], [T0 + 6, -8, 14], 1.6, 3, 0.5), { tone: "hi", crease: "lo" }) +
        S(box([T0 - 1, -8, 7], [T0 + 1, 0.6, 7.8], 0.3, 2), { tone: "hi", crease: "lo" }) +
        L(k.lineOnTop([T0, -8], [T0, 0.6], 7.8, P), { tone: "hi" }) +
        S(k.cylinder(T0, -12.2, 3, 14, 3.4, P, 18), { tone: "mid", inner: L(k.knurl(T0, -12.2, 3, 14, 17.4, 22, P), { tone: "lo" }) }),
    ),
  );
  out.push(S(box([36, -29, 4], [40, -7, 11], 1, 3, 0.4), { tone: "mid" }));
  out.push(D([[38, -26, 11], [38, -10, 11]], 0.42));
  return out.join("");
}

// ---------------------------------------------------------------------------
// Log printer: inlet deck with two docks, gates (fixed spec only), body, roll, alarm, rising paper
// ---------------------------------------------------------------------------

function deck(): string {
  const out: string[] = [];
  const deckPlan = plan(DECK.x0, DECK.y0, DECK.x1, DECK.y1, 2);
  out.push(`<path class="iso-halo" d="${k.haloOf(deckPlan, 0, 10, P)}"/>`);
  out.push(`<path class="iso-halo" d="${k.haloOf(plan(BODY.x0, BODY.y0, BODY.x1, BODY.y1, 3), 0, 14, P)}"/>`);
  out.push(S(k.slabOf(deckPlan, 0, DECK.z1, P, 4, 1), { tone: "mid", inner: L(k.sideSeam(deckPlan, 4, P, 4), { tone: "faint" }) }));
  out.push(slotsX(DECK.x1, range(DECK.y0 + 4, DECK.y1 - 4, 3.2), 6.5, 11));
  out.push(D(range(-22, 22, 11).map((x) => [x, DECK.y0 + 3, DECK.z1] as P3), 0.42));
  out.push(D([[DECK.x0 + 4, DECK.y1, 9], [BODY.x0 - 4, DECK.y1, 9], [BODY.x1 + 4, DECK.y1, 9], [DECK.x1 - 4, DECK.y1, 9]], 0.42));
  for (const id of NODES) out.push(L(k.planOutline(plan(NODE_X[id] - 9.5, DECK.y0 + 1, NODE_X[id] + 9.5, DECK.dockY1, 1.2), DECK.z1, P, 3), { tone: "lo" }));
  return out.join("");
}

/** Left post (before the cartridges), or blade, right post and head (after): the gate exists only with maxSeen. */
function gate(id: NodeId, half: "back" | "front"): string {
  const c = NODE_X[id];
  const z0 = DECK.z1;
  if (half === "back") return part(`gate-${id}-back`, S(box([c - 13, 30.5, z0], [c - 10.5, 33.5, 30], 0.5, 2), { tone: "mid" }), { className: "fig-hide" });
  const blade = part(`shutter-${id}`, S(box([c - 10.5, 31.4, 30.5], [c + 10.5, 32.6, 45.5], 0.3, 2), { tone: "hi", crease: "lo" }) + L(k.segment([c - 10.5, 32.6, 38], [c + 10.5, 32.6, 38], P), { tone: "lo" }), { className: "fig-hide" });
  const front =
    S(box([c + 10.5, 30.5, z0], [c + 13, 33.5, 30], 0.5, 2), { tone: "mid" }) +
    S(box([c - 13.5, 30, 30], [c + 13.5, 34, 46], 1, 3, 0.5), { tone: "mid" }) +
    D([[c - 11, 34, 43.5], [c + 11, 34, 43.5], [c - 11, 34, 32.5], [c + 11, 34, 32.5]], 0.42);
  return blade + part(`gate-${id}-front`, front, { className: "fig-hide" });
}

function inletFront(): string {
  const out: string[] = [];
  for (const id of NODES) out.push(gate(id, "front"));
  for (const id of NODES) {
    const c = NODE_X[id];
    out.push(S(box([c - 12, DECK.dockY1, DECK.z1], [c + 12, DECK.y1, DECK.z1 + 3], 1, 3, 0.4), { tone: "mid" }));
    out.push(L(k.planOutline(plan(c - 8, DECK.dockY1 + 1.1, c + 8, DECK.y1 - 1.1, 0.6), DECK.z1 + 3, P, 2), { tone: "lo" }));
    out.push(D([[c - 10, DECK.y1, DECK.z1 + 1.5], [c + 10, DECK.y1, DECK.z1 + 1.5]], 0.4));
  }
  out.push(S(box([-42, DECK.dockY1 + 0.5, DECK.z1], [BODY.x0, DECK.y1, DECK.z1 + 2.4], 0.6, 2), { tone: "mid" }));
  for (const id of NODES) out.push(pocket(id, "front"));
  return out.join("");
}

function printer(): string {
  const out: string[] = [];
  const body = plan(BODY.x0, BODY.y0, BODY.x1, BODY.y1, 3);
  out.push(S(k.slabOf(body, 0, BODY.z1, P, 6, 1.2), { tone: "mid", inner: L(k.sideSeam(body, 5, P, 6), { tone: "faint" }) }));
  out.push(S(box([BODY.x1, DECK.dockY1 + 0.5, DECK.z1], [42, DECK.y1, DECK.z1 + 2.4], 0.6, 2), { tone: "mid" }));
  out.push(slotsX(BODY.x1, range(BODY.y0 + 6, BODY.y1 - 6, 3.2), 8, 16));
  out.push(slotsY(BODY.y1, range(-2, 6, 2.7), 7, 18));
  out.push(D([[-27, BODY.y1, 19.5], [27, BODY.y1, 19.5], [-27, BODY.y1, 7.5], [27, BODY.y1, 7.5]], 0.45));
  out.push(D([[-26, BODY.y0 + 3, BODY.z1], [26, BODY.y0 + 3, BODY.z1], [-26, BODY.y1 - 3, BODY.z1], [26, BODY.y1 - 3, BODY.z1]], 0.45));
  // Front face: the highest-token window (fixed spec only) and the storage alarm lens in its ring.
  out.push(part("window", recess({ x0: -25, x1: -7, z0: 6.5, z1: 19, r: 1.6, depth: 2 }, BODY.y1, digitsY("max-seen-digit", BODY.y1 - 2, -16, 8.6, 14.5)), { className: "fig-hide" }));
  const alarm: P2 = [16, 12.8];
  out.push(L(k.sideRing([alarm[0], BODY.y1, alarm[1]], 5.6, "y", P, 28), { tone: "lo" }));
  const lens = prism("y", circle(alarm[0], alarm[1], 3.9, 18), BODY.y1, BODY.y1 + 2.2);
  out.push(part("alarm", S(lens, { tone: "hi", crease: "lo" }), { className: "fig-lamp" }));
  out.push(L(lens.outline, { tone: "hi" }));
  out.push(L(k.sideRing([alarm[0], BODY.y1 + 2.2, alarm[1]], 2.1, "y", P, 20), { tone: "lo" }));
  // Top: the roll in its cradle cheeks, the paper guide, the slot.
  out.push(S(box([-16, 59, BODY.z1], [-13, 71, 31], 0.8, 2, 0.3), { tone: "mid" }));
  out.push(S(prism("x", circle(65, 29, 6.5, 18), -13, 13), { tone: "hi", crease: "lo" }));
  out.push(`<g transform="${faceX(13)}">${L(flat(-65 - 2.2, 26.8, -65 + 2.2, 31.2, 2.2, 4), { tone: "lo" })}</g>`);
  out.push(S(box([13, 59, BODY.z1], [16, 71, 31], 0.8, 2, 0.3), { tone: "mid" }));
  out.push(`<path class="iso-shade" data-shade="0" d="${k.pathOf([at([-12, 83.4, BODY.z1]), at([12, 83.4, BODY.z1]), at([12, 85.6, BODY.z1]), at([-12, 85.6, BODY.z1])], true)}"/>`);
  out.push(L(k.planOutline(plan(-12, 83.4, 12, 85.6, 0.6), BODY.z1, P, 2), { tone: "lo" }));
  out.push(S(box([-12.5, 79.6, BODY.z1], [12.5, 83.4, BODY.z1 + 5], 0.6, 2, 0.3), { tone: "mid" }));
  // Paper strip: rest = nothing printed, its top edge just out of the slot. Clipped at the body's top.
  const tail = PAPER.lead - ROWS * NOTCH - 12;
  const rows = range(1, ROWS, 1).map((row) => {
    const centre = PAPER.lead - (row - 0.5) * NOTCH;
    return part(`row-${row}`, digitsY(`row-${row}-digit`, PAPER.y1, 0, centre - 5.4, 15.5), { className: "fig-lamp" });
  });
  const paper = S(box([-PAPER.half, PAPER.y0, tail], [PAPER.half, PAPER.y1, PAPER.lead], 0.2, 2), { tone: "hi", crease: "lo" });
  const corners: P3[] = [];
  for (const x of [-PAPER.half - 1, PAPER.half + 1]) for (const y of [PAPER.y0 - 1, PAPER.y1 + 1]) for (const z of [BODY.z1, 140]) corners.push([x, y, z]);
  out.push(`<clipPath id="lease-strip-clip"><path d="${k.pathOf(hull(corners.map(at)), true)}"/></clipPath>`);
  out.push(`<g clip-path="url(#lease-strip-clip)">${part("strip", paper + rows.join(""))}</g>`);
  // Tear bar in front of the slot, its serration as a row of dots.
  out.push(S(box([-12.5, 85.6, BODY.z1], [12.5, 87.4, BODY.z1 + 1.6], 0.4, 2), { tone: "lo" }));
  out.push(D(range(-11, 11, 1.4).map((x) => [x, 87.4, BODY.z1 + 1.6] as P3), 0.3, "lo"));
  return out.join("");
}

// ---------------------------------------------------------------------------

export default function build(): FigureArt {
  const body = [
    base(),
    lockServerDeck(),
    node("n1"),
    lockServer(),
    node("n2"),
    track("n1"),
    timer(),
    pocket("n1", "back"),
    pocket("n2", "back"),
    track("n2"),
    deck(),
    gate("n1", "back"),
    gate("n2", "back"),
    cartridge("n1"),
    cartridge("n2"),
    inletFront(),
    printer(),
  ];
  const svg = k.figureSvg({ width: W, height: H, label: WORDS.drawing, body });
  return artOf(svg, P);
}

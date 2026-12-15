/**
 * oracle: a reel-to-reel tape reader lying on a bench (parts list and mapping in model.ts).
 * Drawn once at rest (line 1's tape, pins down, clamp up); poses slide the tape's frames, raise and drop
 * the pins, drop the clamp with the last pin, and switch the lit pins, the red clamp and frame, the green
 * lamp, the holes and the digits.
 *
 * The pin bank is the subject: tall flag pins in front of a slotted back plate at the front of the deck,
 * nearest the camera so nothing covers them, with a count window beside them. The clamp slides on the back
 * plate's left end, over the read position: when the last pin drops it drops too, and its jaw lands on the
 * tape at the frame being read.
 *
 * Painter's order (back to front, fixed by construction; every moving part keeps one slot):
 *   feet -> deck -> reel bottoms + packs -> reader head lower course -> roller bases + sleeves -> TAPE ->
 *   read-frame patch (red at the violation) -> frames and holes (moving, clipped to the run) -> roller tops
 *   -> reel tops -> reader head upper course + cap -> clamp (moving) -> bank base -> back plate (in front of
 *   the clamp's side) -> count box + lamp -> pin collars, rods (moving, clipped at their collars) and flags.
 * Everything drawn after the tape is above its top edge or in front of its face; everything after the
 * back plate is in front of it.
 */
import { artOf, k, part, textSlot } from "../build/helpers.ts";
import type { FigureArt } from "../runtime/types.ts";
import { FRAMES, holeSlots, LIFT, PINS, PITCH, WORDS, type Track } from "./model.ts";

type P2 = [number, number];
type P3 = [number, number, number];

const W = 600;
/** Margins round the machine: wide at the sides, where phones crop 6% of the drawing each side. */
const PAD_X = 40;
const PAD_Y = 16;

// The deck, on four feet.
const FOOT = 5;
const DECK: k.Plan = { x: -76, y: -54, w: 152, d: 84, r: 8 };
const DECK_FRONT = DECK.y + DECK.d;
const PLINTH = 2.5;
const CASE_TOP = 16;
const FACE: k.Plan = k.insetPlan(DECK, 4.5);
const DT = CASE_TOP + 0.8; // deck top: the faceplate

// Tape: a ribbon on edge, as wide as the reel packs, across the middle of the deck.
const ZT0 = DT + 3.6;
const TW = 12;
const ZT1 = ZT0 + TW;
const TT = 0.8; // thickness
const TY = 6; // front face of the straight run
const RUN = 40; // rollers at +-RUN
const ROLL_R = 4;
const ROLL_Y = TY - TT - ROLL_R;
const A: P2 = [-RUN, ROLL_Y];
const B: P2 = [RUN, ROLL_Y];
const FLANGE_T = 1.2;
/** The read position: the frame being read sits here, in front of the reader head and under the clamp's jaw. */
const RX = -14;

// Reels at the back corners.
const REEL_R = 21;
const SUPPLY: P2 = [-48, -30];
const TAKEUP: P2 = [48, -30];
const PACK_SUPPLY = 15;
const PACK_TAKEUP = 10.5;

// Reader head behind the tape, in two courses: beside the tape, then above its top edge.
const HEAD: k.Plan = { x: RX - 13, y: -12, w: 26, d: TY - TT - 0.6 + 12, r: 1.5 };
const HEAD_SPLIT = ZT1 + 1;
const HEAD_TOP = 42;
const CAP_TOP = HEAD_TOP + 3;

// The pin bank at the front: a base, a slotted back plate, one tall flag pin per candidate, a count box.
const BASE: k.Plan = { x: -7, y: TY + 3, w: 63, d: 14, r: 1.5 };
const BASE_TOP = DT + 5;
const PIN_X = Array.from({ length: PINS }, (_, i) => 7 + i * 17);
const FLAG = { w: 13, h: 9 };
const BACK: k.Plan = { x: -6, y: TY + 3.6, w: PIN_X[PINS - 1]! + FLAG.w / 2 + 3.5 + 6, d: 2.4, r: 0.6 };
const BACK_FRONT = BACK.y + BACK.d;
const PIN_Y = BACK_FRONT + 2.8; // rod centre
const ROD_R = 2;
const COLLAR_TOP = BASE_TOP + 1.8;
const FLAG_Y: [number, number] = [PIN_Y + 1.2, PIN_Y + 3];
const FT_DOWN = COLLAR_TOP + 3.4 + FLAG.h; // flag top, lowered
const FT_UP = FT_DOWN + LIFT; // flag top, raised
const BACK_TOP = FT_UP + 4;
// The clamp: a head over the read position that slides on the back plate's left end; the jaw under it
// reaches the tape's top edge when it is down. Drawn UP; it drops LIFT, as far as a pin falls.
const J = 4;
// Its front is in the back plate's plane, so it covers no more of the read frame than its jaw does.
const CLAMP: k.Plan = { x: RX - 9, y: TY - TT - 0.2, w: BACK.x - (RX - 9), d: BACK_FRONT - (TY - TT - 0.2), r: 1.2 };
const CLAMP_Z = ZT1 + J + LIFT; // clamp head bottom, up
const CLAMP_H = 13;
const JAW: k.Plan = { x: RX - 6, y: CLAMP.y + 0.1, w: 12, d: TT + 2.4, r: 0.6 };
const COUNT: k.Plan = { x: BACK.x + BACK.w + 2, y: BACK.y, w: 14, d: 10, r: 1.2 };
const COUNT_TOP = BASE_TOP + 24;
const LAMP: P2 = [COUNT.x + COUNT.w / 2, COUNT.y + COUNT.d / 2];

const S = k.solidSvg;
const L = k.lineSvg;
const D = k.dotsSvg;

export default function build(): FigureArt {
  // Fit the viewBox to the machine: its ratio is the machine's own (landscape), PAD_X and PAD_Y round it.
  const extremes: P3[] = [
    ...k.boxCorners(DECK, -FOOT, 0),
    ...k.boxCorners(CLAMP, CLAMP_Z, CLAMP_Z + CLAMP_H),
    ...k.boxCorners(BACK, BASE_TOP, BACK_TOP + 2.2),
    [SUPPLY[0], SUPPLY[1] - REEL_R, ZT1 + 6],
    [TAKEUP[0] + REEL_R, TAKEUP[1], ZT1 + 6],
    [SUPPLY[0] - REEL_R, SUPPLY[1], ZT1 + 6],
  ];
  const unit = k.fitProjection(extremes, 1000, 1000, { pad: 0, azimuth: 52 });
  const flat0 = extremes.map((p) => k.iso(p, unit));
  const spanX = Math.max(...flat0.map((f) => f[0])) - Math.min(...flat0.map((f) => f[0]));
  const spanY = Math.max(...flat0.map((f) => f[1])) - Math.min(...flat0.map((f) => f[1]));
  const H = Math.round(((W - 2 * PAD_X) * spanY) / spanX + 2 * PAD_Y);
  const inner = k.fitProjection(extremes, W - 2 * PAD_X, H - 2 * PAD_Y, { pad: 0, azimuth: 52 });
  const P: k.Projection = { ...inner, origin: [inner.origin[0] + PAD_X, inner.origin[1] + PAD_Y] };
  const at = (p: P3): k.Flat => k.iso(p, P);
  const path = (points: P3[], closed = false): string => k.pathOf(points.map(at), closed);
  const planeOf = (y: number): string => k.sideMatrix([0, y], 0, P, "left");
  const flat = (x0: number, z0: number, x1: number, z1: number, r: number, steps = 6): string =>
    k.pathOf(k.roundedPlan({ x: x0, y: z0, w: x1 - x0, d: z1 - z0, r }, steps).map(([u, z]) => [u, -z] as k.Flat), true);
  const screws = (plan: k.Plan, inset: number, z: number, ring = 1.6): string =>
    L(k.corners(plan, inset).map(([x, y]) => k.ring(x, y, ring, z, P, 14)).join(""), { tone: "lo" }) + D(k.corners(plan, inset).map(([x, y]) => at([x, y, z])), { size: 0.45 });
  const halo = (plan: k.Plan, z: number, h: number): string => `<path class="iso-halo" d="${k.haloOf(plan, z, h, P)}"/>`;
  const circlePlan = (c: P2, r: number): k.Plan => ({ x: c[0] - r, y: c[1] - r, w: 2 * r, d: 2 * r, r });
  const { sinA, cosA } = k.cameraOf(P);
  const facing = Math.atan2(sinA, cosA);
  const engrave = (x: number, y: number, z: number, text: string): string => k.faceTextSvg(k.sideMatrix([x, y], z, P, "left"), text, { size: 2.6, tone: "mid", anchor: "middle" });

  // A window recessed `depth` into a vertical face at y (facing +y): walls, back, content, clip, bezel line.
  let clips = 0;
  const recess = (y: number, x0: number, x1: number, z0: number, z1: number, r: number, depth: number, inside: (back: string) => string): string => {
    const id = `oracle-win-${clips++}`;
    const ring = k.roundedPlan({ x: x0, y: z0, w: x1 - x0, d: z1 - z0, r }, 5);
    const cx = (x0 + x1) / 2;
    const cz = (z0 + z1) / 2;
    const tops: string[] = [];
    const sides: string[][] = [[], [], [], []];
    ring.forEach(([ax, az], index) => {
      const [bx, bz] = ring[(index + 1) % ring.length]!;
      const length = Math.hypot(bx - ax, bz - az) || 1;
      let [nx, nz] = [(bz - az) / length, -(bx - ax) / length];
      if (nx * (cx - (ax + bx) / 2) + nz * (cz - (az + bz) / 2) < 0) [nx, nz] = [-nx, -nz];
      if (nx <= 0 && nz <= 0) return;
      const quad = k.pathOf([at([ax, y, az]), at([bx, y, bz]), at([bx, y - depth, bz]), at([ax, y - depth, az])], true);
      if (nz >= nx) tops.push(quad);
      else sides[Math.min(3, Math.max(0, Math.floor(((nx * -sinA + 1) / 2) * 4)))]!.push(quad);
    });
    const shape = flat(x0, z0, x1, z1, r, 5);
    return [
      `<clipPath id="${id}"><path transform="${planeOf(y)}" d="${shape}"/></clipPath>`,
      `<g clip-path="url(#${id})">`,
      `<path class="iso-top" d="${tops.join("")}"/>`,
      ...sides.map((d, shade) => (d.length ? `<path class="iso-shade" data-shade="${shade}" d="${d.join("")}"/>` : "")),
      `<g transform="${planeOf(y - depth)}"><path class="iso-shade" data-shade="2" d="${shape}"/><path class="iso-line" data-tone="faint" d="${shape}"/></g>`,
      inside(planeOf(y - depth)),
      `</g>`,
      `<g transform="${planeOf(y)}"><path class="iso-line" data-tone="lo" d="${shape}"/></g>`,
    ].join("");
  };
  // A digit window: the text sits on the window's back plane, centred, sized to the window.
  const digits = (id: string, initial: string, x0: number, x1: number, z0: number, z1: number, y: number, wrap = (svg: string) => svg): string => {
    const size = (z1 - z0) * 0.72;
    return recess(y, x0, x1, z0, z1, 1.2, 1.4, (back) => wrap(textSlot(id, back, initial, { size, x: (x0 + x1) / 2, y: -((z0 + z1) / 2 - size * 0.36), tone: "hi" })));
  };

  const out: string[] = [];

  // ---- base: four feet under the deck --------------------------------------------------------------------
  out.push(halo(DECK, -FOOT, 6));
  const byDepth = (points: k.Plane[]): k.Plane[] => [...points].sort((a, b) => k.depthOf([a[0], a[1], 0], P) - k.depthOf([b[0], b[1], 0], P));
  for (const [x, y] of byDepth(k.corners(DECK, 14))) {
    out.push(S(k.cylinder(x, y, 6, -FOOT, 1.4, P, 20), { tone: "lo" }));
    out.push(S(k.cylinder(x, y, 4.6, -FOOT + 1.4, FOOT - 1.4, P, 20), { tone: "mid" }));
  }

  // ---- deck: plinth, case with a seam, faceplate with screws, vents, line counter, transport keys ---------
  out.push(S(k.slabOf(k.insetPlan(DECK, 2.5), 0, PLINTH, P, 8), { tone: "lo" }));
  out.push(S(k.slabOf(DECK, PLINTH, CASE_TOP - PLINTH, P, 8, 1.2), { tone: "mid", inner: L(k.sideSeam(DECK, 6, P, 8), { tone: "faint" }) }));
  out.push(S(k.slabOf(FACE, CASE_TOP, DT - CASE_TOP, P, 6, 0.5), { tone: "mid" }));
  out.push(screws(FACE, 5, DT));
  const vents = (x0: number, n: number): string => `<g transform="${planeOf(DECK_FRONT)}">${L(Array.from({ length: n }, (_, i) => flat(x0 + i * 3.6, 7.5, x0 + 1.4 + i * 3.6, 13, 0.7, 3)).join(""), { tone: "lo" })}</g>`;
  out.push(vents(-68, 9), vents(12, 12));
  // Line counter under the read position: a bezel, a two-digit window, a reset key.
  const BEZEL: k.Plan = { x: RX - 13, y: DECK_FRONT, w: 26, d: 1.4, r: 0.8 };
  out.push(S(k.slabOf(BEZEL, 3.4, 11, P, 3, 0.4), { tone: "mid" }));
  out.push(digits("counter", "01", RX - 9, RX + 5.6, 4.8, 13.4, DECK_FRONT + BEZEL.d));
  out.push(S(k.slabOf({ x: RX + 7.6, y: DECK_FRONT + BEZEL.d, w: 3.8, d: 1.2, r: 0.7 }, 7, 4, P, 3), { tone: "mid" }));
  for (const x of [-69, -56.5]) {
    const key: k.Plan = { x, y: 18, w: 10.5, d: 6, r: 1 };
    out.push(S(k.slabOf(key, DT, 2.6, P, 3, 0.4), { tone: "mid" }) + L(k.planOutline(k.insetPlan(key, 1.6), DT + 2.6, P, 3), { tone: "faint" }));
  }

  // ---- reels (bottom flange and pack) ------------------------------------------------------------------
  const reels: Array<{ c: P2; pack: number }> = [
    { c: SUPPLY, pack: PACK_SUPPLY },
    { c: TAKEUP, pack: PACK_TAKEUP },
  ];
  for (const { c, pack } of reels) {
    out.push(halo(circlePlan(c, REEL_R - 3), DT, 3));
    out.push(S(k.cylinder(c[0], c[1], REEL_R, ZT0 - FLANGE_T, FLANGE_T, P, 28, 0.4), { tone: "mid" }));
    out.push(S(k.cylinder(c[0], c[1], pack, ZT0, TW, P, 28), { tone: "hi", crease: "lo" }));
  }

  // ---- reader head, lower course (beside the tape, behind it) ------------------------------------------------
  out.push(S(k.slabOf(HEAD, DT, HEAD_SPLIT - DT, P, 4, 0), { tone: "mid" }));

  // ---- rollers: base and sleeve ------------------------------------------------------------------------
  for (const c of [A, B]) {
    out.push(S(k.cylinder(c[0], c[1], 6.2, DT, ZT0 - DT, P, 20, 0.3), { tone: "mid" }));
    out.push(S(k.cylinder(c[0], c[1], ROLL_R, ZT0, TW, P, 18), { tone: "mid", crease: "none" }));
  }

  // ---- the tape: supply pack -> roller A -> straight run -> roller B -> take-up pack ----------------------
  out.push(S(k.extrude(ribbon(facing), ZT0, TW, P, { convex: false }), { tone: "hi", crease: "lo" }));
  // The read frame: a patch at the read position, outlined, red at the line no state fits (ink outline kept).
  const FY = TY + 0.35;
  out.push(part("frame-red", S(k.slabOf({ x: RX - PITCH / 2, y: TY, w: PITCH, d: 0.35, r: 0 }, ZT0, TW, P, 2), { tone: "hi", crease: "none" }), { className: "fig-lamp" }));
  // Frames (a closed border each) and punched holes, drawn for line 1 at the read position; they slide +x one
  // PITCH per line. The run's clip hides the frames that are wound on a reel.
  const centre = (frame: number): number => RX - (frame - 1) * PITCH;
  const marks = Array.from({ length: FRAMES }, (_, i) => {
    const c = centre(i + 1);
    return k.pathOf(k.roundedPlan({ x: c - PITCH / 2 + 0.7, y: ZT0 + 0.9, w: PITCH - 1.4, d: TW - 1.8, r: 0.9 }, 3).map(([x, z]) => at([x, FY, z])), true);
  }).join("");
  // Holes are faint until the head has read their frame; a read frame's holes are drawn solid over them.
  const hole = (x: number, z: number, r: number, read: boolean): string => `<path style="fill:var(--anatomy-${read ? "mid" : "faint"})" d="${k.sideRing([x, FY, z], r, "y", P, 14)}"/>`;
  const trackZ: Record<Track, number> = { attempts: ZT0 + 2.8, charges: ZT1 - 2.8 };
  const holeAt = (frame: number, track: Track, slot: number, read: boolean): string => hole(centre(frame) + (slot - 0.5) * 3.8, trackZ[track], 1.05, read);
  const sprocket = (frame: number, read: boolean): string => hole(centre(frame), (ZT0 + ZT1) / 2, 0.6, read);
  const slots = holeSlots();
  const faint =
    Array.from({ length: FRAMES }, (_, i) => sprocket(i + 1, false)).join("") +
    slots.map((h) => (h.part ? part(h.part, holeAt(h.frame, h.track, h.slot, false), { className: "fig-hide" }) : holeAt(h.frame, h.track, h.slot, false))).join("");
  const read =
    Array.from({ length: FRAMES }, (_, i) => {
      const frame = i + 1;
      const fixed = slots.filter((h) => h.frame === frame && !h.part).map((h) => holeAt(frame, h.track, h.slot, true)).join("");
      return part(`frame-${frame}-read`, sprocket(frame, true) + fixed, { className: "fig-hide" });
    }).join("") + slots.filter((h) => h.part).map((h) => part(`${h.part}-read`, holeAt(h.frame, h.track, h.slot, true), { className: "fig-hide" })).join("");
  const runClip = path([[-RUN, FY, ZT0 - 0.6], [RUN, FY, ZT0 - 0.6], [RUN, FY, ZT1 + 0.6], [-RUN, FY, ZT1 + 0.6]], true);
  out.push(`<clipPath id="oracle-run"><path d="${runClip}"/></clipPath>`);
  out.push(`<g clip-path="url(#oracle-run)">${part("tape-frames", L(marks, { tone: "mid" }) + faint + read)}</g>`);

  // ---- rollers: top flanges ---------------------------------------------------------------------------------
  for (const c of [A, B]) {
    out.push(S(k.cylinder(c[0], c[1], 6.2, ZT1, FLANGE_T, P, 20, 0.3), { tone: "mid" }));
    out.push(L(k.ring(c[0], c[1], 1.4, ZT1 + FLANGE_T, P, 12), { tone: "lo" }) + D([at([c[0], c[1], ZT1 + FLANGE_T])], { size: 0.45 }));
  }

  // ---- reels: top flange with three windows onto the wound tape, hub with drive dogs and spindle ----------
  for (const { c, pack } of reels) {
    const z = ZT1 + FLANGE_T;
    const windows: string[] = [];
    const layers: string[] = [];
    for (const mid of [30, 150, 270]) {
      const a0 = ((mid - 32) * Math.PI) / 180;
      const a1 = ((mid + 32) * Math.PI) / 180;
      const arcPts = (r: number, from: number, to: number): P3[] =>
        Array.from({ length: 13 }, (_, i) => {
          const a = from + ((to - from) * i) / 12;
          return [c[0] + r * Math.cos(a), c[1] + r * Math.sin(a), z] as P3;
        });
      windows.push(path([...arcPts(8, a0, a1), ...arcPts(REEL_R - 3.4, a1, a0)], true));
      for (const r of [pack, pack - 2.6, pack - 5.2].filter((r) => r > 9)) layers.push(path(arcPts(r, a0, a1)));
    }
    out.push(
      S(k.cylinder(c[0], c[1], REEL_R, ZT1, FLANGE_T, P, 28, 0.4), {
        tone: "mid",
        inner: `<path class="iso-shade" data-shade="1" d="${windows.join("")}"/>` + L(layers.join(""), { tone: "faint" }) + L(windows.join(""), { tone: "lo" }),
      }),
    );
    out.push(S(k.cylinder(c[0], c[1], 5.2, z, 2.6, P, 20, 0.3), { tone: "mid" }));
    out.push(D([0, 120, 240].map((d) => at([c[0] + 3.4 * Math.cos((d * Math.PI) / 180), c[1] + 3.4 * Math.sin((d * Math.PI) / 180), z + 2.6])), { size: 0.45 }));
    out.push(L(k.ring(c[0], c[1], 1.7, z + 2.6, P, 14), { tone: "mid" }) + D([at([c[0], c[1], z + 2.6])], { size: 0.5, tone: "hi" }));
  }

  // ---- reader head, upper course above the tape, and its cap ---------------------------------------------------
  out.push(S(k.slabOf(HEAD, HEAD_SPLIT, HEAD_TOP - HEAD_SPLIT, P, 4, 0.5), { tone: "mid" }));
  const HF = HEAD.y + HEAD.d; // head front face
  // The read gap: a pair of guide marks on the head front, either side of the read position, down to the tape.
  out.push(L([RX - PITCH / 2, RX + PITCH / 2].map((x) => k.segment([x, HF, HEAD_SPLIT], [x, HF, HEAD_TOP], P)).join(""), { tone: "lo" }));
  const CAP: k.Plan = { x: HEAD.x - 1.5, y: HEAD.y - 1.5, w: HEAD.w + 3, d: HEAD.d + 3, r: 2 };
  out.push(S(k.slabOf(CAP, HEAD_TOP, CAP_TOP - HEAD_TOP, P, 5, 0.8), { tone: "mid" }));
  out.push(screws(CAP, 3.2, CAP_TOP, 1.2));

  // ---- the clamp (moving): a head over the read position, sliding on the back plate's left end, with the jaw
  // under it and the expected | observed windows on its front. Red at the line no state fits, ink outlines kept.
  const clampBody = S(k.slabOf(JAW, CLAMP_Z - J, J, P, 3, 0.3), { tone: "mid" }) + S(k.slabOf(CLAMP, CLAMP_Z, CLAMP_H, P, 4, 0.6), { tone: "mid" });
  const CF = CLAMP.y + CLAMP.d;
  const wz0 = CLAMP_Z + 1.4;
  const wz1 = CLAMP_Z + CLAMP_H - 4.6;
  const wx = CLAMP.x + 1.3;
  const ww = (CLAMP.w - 3.4) / 2;
  const clamp = [
    part("clamp-body", clampBody, { className: "fig-lamp" }),
    D([at([CLAMP.x + 2.4, CLAMP.y + 2, CLAMP_Z + CLAMP_H]), at([CLAMP.x + CLAMP.w - 2.4, CLAMP.y + 2, CLAMP_Z + CLAMP_H])], { size: 0.45 }),
    digits("expected", "", wx, wx + ww, wz0, wz1, CF),
    digits("observed", "", wx + ww + 0.8, wx + 2 * ww + 0.8, wz0, wz1, CF, (svg) => part("observed-lamp", svg, { className: "fig-lamp" })),
    engrave(wx + ww / 2, CF, CLAMP_Z + CLAMP_H - 3.7, "exp"),
    engrave(wx + ww * 1.5 + 0.8, CF, CLAMP_Z + CLAMP_H - 3.7, "obs"),
  ];
  out.push(part("clamp", clamp.join("")));

  // ---- the pin bank: base, slotted back plate, count box with the lamp ----------------------------------------
  out.push(halo(BASE, DT, 4));
  out.push(S(k.slabOf(BASE, DT, BASE_TOP - DT, P, 4, 0.6), { tone: "mid", inner: L(k.sideSeam(BASE, DT + 1.6, P, 4), { tone: "faint" }) }));
  out.push(screws(BASE, 2.4, BASE_TOP, 1.1));
  out.push(S(k.slabOf(BACK, BASE_TOP, BACK_TOP - BASE_TOP, P, 3, 0.4), { tone: "mid" }));
  // A cap rail along the plate's top edge, screwed down at both ends.
  const RAIL: k.Plan = { x: BACK.x - 0.6, y: BACK.y - 0.8, w: BACK.w + 1.2, d: BACK.d + 1.6, r: 0.8 };
  out.push(S(k.slabOf(RAIL, BACK_TOP, 2.2, P, 3, 0.4), { tone: "mid" }));
  out.push(D([at([RAIL.x + 2, RAIL.y + RAIL.d / 2, BACK_TOP + 2.2]), at([RAIL.x + RAIL.w - 2, RAIL.y + RAIL.d / 2, BACK_TOP + 2.2])], { size: 0.45 }));
  // A slot per pin, as long as its travel: the flag's place against it says up or down in a still.
  const slotZ0 = FT_DOWN - FLAG.h - 1.2;
  const slotZ1 = FT_UP + 1.2;
  out.push(`<g transform="${planeOf(BACK_FRONT)}">${L(PIN_X.map((x) => flat(x - 1.6, slotZ0, x + 1.6, slotZ1, 1.6, 4)).join(""), { tone: "lo" })}</g>`);
  // Ticks rooted on each slot's edge at the raised and the lowered flag top.
  out.push(L(PIN_X.flatMap((x) => [FT_UP, FT_DOWN].map((z) => k.segment([x + 1.6, BACK_FRONT, z], [x + 3.6, BACK_FRONT, z], P))).join(""), { tone: "mid" }));
  out.push(D([[BACK.x + 1.8, BACK_TOP - 2.4], [BACK.x + BACK.w - 1.8, BACK_TOP - 2.4], [BACK.x + 1.8, BASE_TOP + 2.4], [BACK.x + BACK.w - 1.8, BASE_TOP + 2.4]].map(([x, z]) => at([x!, BACK_FRONT, z!])), { size: 0.45 }));
  out.push(S(k.slabOf(COUNT, BASE_TOP, COUNT_TOP - BASE_TOP, P, 4, 0.6), { tone: "mid" }));
  out.push(digits("count", "1", COUNT.x + 2.5, COUNT.x + COUNT.w - 2.5, BASE_TOP + 6, BASE_TOP + 18, COUNT.y + COUNT.d));
  out.push(D([at([COUNT.x + 2.2, COUNT.y + COUNT.d, BASE_TOP + 2.6]), at([COUNT.x + COUNT.w - 2.2, COUNT.y + COUNT.d, BASE_TOP + 2.6])], { size: 0.45 }));
  // The passed lamp on the count box: housing, the lens, the lens again in green over it, and an ink outline.
  out.push(S(k.cylinder(LAMP[0], LAMP[1], 3.8, COUNT_TOP, 3, P, 20, 0.4), { tone: "mid" }) + L(k.knurl(LAMP[0], LAMP[1], 3.8, COUNT_TOP, COUNT_TOP + 3, 24, P, 0.5), { tone: "faint" }));
  const lens = k.cylinder(LAMP[0], LAMP[1], 2.9, COUNT_TOP + 3, 2.8, P, 18, 0.4);
  out.push(S(lens, { tone: "hi", crease: "none" }));
  out.push(part("lamp-pass", S(lens, { tone: "hi", crease: "none" }), { className: "fig-pass fig-hide" }));
  out.push(`<path class="iso-line iso-edge" data-tone="hi" d="${lens.outline}"/>`);

  // ---- the pins: a collar each, a rod clipped at the collar's hole, a flag; raised is lit, lowered is dark ------
  PIN_X.forEach((x, index) => {
    const n = index + 1;
    out.push(S(k.cylinder(x, PIN_Y, 3, BASE_TOP, COLLAR_TOP - BASE_TOP, P, 18, 0.3), { tone: "mid" }));
    out.push(L(k.ring(x, PIN_Y, ROD_R + 0.15, COLLAR_TOP, P, 16), { tone: "lo" }));
    const arc: k.Flat[] = Array.from({ length: 17 }, (_, i) => {
      const a = facing - Math.PI / 2 + (i / 16) * Math.PI;
      return at([x + (ROD_R + 0.15) * Math.cos(a), PIN_Y + (ROD_R + 0.15) * Math.sin(a), COLLAR_TOP]);
    });
    const first = arc[0]!;
    const last = arc[arc.length - 1]!;
    const top = Math.min(first[1], last[1]) - 200;
    out.push(`<clipPath id="oracle-pin-${n}"><path d="${k.pathOf([[first[0] - 2, first[1]], ...arc, [last[0] + 2, last[1]], [last[0] + 2, top], [first[0] - 2, top]], true)}"/></clipPath>`);
    const flagZ0 = FT_DOWN - FLAG.h;
    const rod = k.cylinder(x, PIN_Y, ROD_R, COLLAR_TOP - LIFT - 1, flagZ0 + 1 - (COLLAR_TOP - LIFT - 1), P, 16);
    out.push(`<g clip-path="url(#oracle-pin-${n})">${part(`pin-${n}-rod`, S(rod, { tone: "hi", crease: "none" }), { className: "fig-lit" })}</g>`);
    const flagPlan: k.Plan = { x: x - FLAG.w / 2, y: FLAG_Y[0], w: FLAG.w, d: FLAG_Y[1] - FLAG_Y[0], r: 0.5 };
    const flagPaths = k.slabOf(flagPlan, flagZ0, FLAG.h, P, 2, 0.4);
    // The lowered flag's front face, filled dark; hidden while the pin is up.
    const face = path([[flagPlan.x + 0.5, FLAG_Y[1], flagZ0], [flagPlan.x + FLAG.w - 0.5, FLAG_Y[1], flagZ0], [flagPlan.x + FLAG.w - 0.5, FLAG_Y[1], FT_DOWN], [flagPlan.x + 0.5, FLAG_Y[1], FT_DOWN]], true);
    const dark = part(`pin-${n}-down`, `<path class="iso-shade" data-shade="0" d="${face}"/>`, { className: "fig-hide" });
    out.push(part(`pin-${n}`, S(flagPaths, { tone: "hi", crease: "lo", inner: dark }) + D([at([x - FLAG.w / 2 + 1.6, FLAG_Y[1], FT_DOWN - 1.6]), at([x + FLAG.w / 2 - 1.6, FLAG_Y[1], FT_DOWN - 1.6])], { size: 0.5, tone: "hi" }), { className: "fig-lit" }));
  });

  const svg = k.figureSvg({ width: W, height: H, label: WORDS.drawing, body: out });
  return artOf(svg, P);
}

// ---------------------------------------------------------------------------------------------------------
// Tape path geometry (plan view, world units).
// ---------------------------------------------------------------------------------------------------------

/** The outer common tangent of two circles on the side `side` points to (unit, roughly): a point on each. */
function outerTangent(c1: P2, r1: number, c2: P2, r2: number, side: P2): [P2, P2] {
  const dx = c2[0] - c1[0];
  const dy = c2[1] - c1[1];
  const alpha = Math.atan2(dy, dx);
  const delta = Math.acos((r1 - r2) / Math.hypot(dx, dy));
  const best = [alpha + delta, alpha - delta].map((b): P2 => [Math.cos(b), Math.sin(b)]).sort((p, q) => q[0] * side[0] + q[1] * side[1] - (p[0] * side[0] + p[1] * side[1]))[0]!;
  return [
    [c1[0] + r1 * best[0], c1[1] + r1 * best[1]],
    [c2[0] + r2 * best[0], c2[1] + r2 * best[1]],
  ];
}

function arc(c: P2, r: number, from: number, to: number, steps: number): P2[] {
  return Array.from({ length: steps + 1 }, (_, i) => {
    const a = from + ((to - from) * i) / steps;
    return [c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)] as P2;
  });
}

/**
 * The ribbon's plan outline: the centreline from pack to pack, offset by half the thickness either side.
 * On the take-up side, whose pack faces the viewer where the tape meets it, the ribbon goes on round the
 * pack as its outer layer as far as the pack's silhouette (`facing` - 90 degrees), so it never ends on a face.
 */
function ribbon(facing: number): k.Plane[] {
  const rc = ROLL_R + TT / 2;
  // The tape leaves each pack on its outer side and runs forward to the outer side of its roller.
  const [p0, q0] = outerTangent(SUPPLY, PACK_SUPPLY + TT / 2, A, rc, [-1, 0]);
  const [q1, p1] = outerTangent(B, rc, TAKEUP, PACK_TAKEUP + TT / 2, [1, 0]);
  const angle = (p: P2, c: P2): number => Math.atan2(p[1] - c[1], p[0] - c[0]);
  // Both rollers are wrapped clockwise in plan: A from its left side round to its front, B from its front to its right.
  const fromA = angle(q0, A) < Math.PI / 2 ? angle(q0, A) + 2 * Math.PI : angle(q0, A);
  const onPack = arc(TAKEUP, PACK_TAKEUP + TT / 2, angle(p1, TAKEUP), facing - Math.PI / 2, 6);
  const line: P2[] = [p0, ...arc(A, rc, fromA, Math.PI / 2, 10), ...arc(B, rc, Math.PI / 2, angle(q1, B), 10), ...onPack];
  const left: P2[] = [];
  const right: P2[] = [];
  line.forEach((p, i) => {
    const a = line[Math.max(0, i - 1)]!;
    const b = line[Math.min(line.length - 1, i + 1)]!;
    const t = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const n: P2 = [-(b[1] - a[1]) / t, (b[0] - a[0]) / t];
    left.push([p[0] + (n[0] * TT) / 2, p[1] + (n[1] * TT) / 2]);
    right.push([p[0] - (n[0] * TT) / 2, p[1] - (n[1] * TT) / 2]);
  });
  return [...left, ...right.reverse()];
}

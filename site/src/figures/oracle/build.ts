/**
 * Fig 3 · oracle: a reel-to-reel tape reader lying on a bench (parts list and mapping in model.ts).
 * Drawn once at rest (line 1, pins down, clamp up); poses slide the tape's frame marks, raise pins,
 * drop the clamp, move the client slider, and switch the lamps, holes and digits.
 *
 * Painter's order (back to front, fixed by construction; every moving part keeps one slot):
 *   bench -> deck -> reel bottoms + packs -> lower courses of head, pin tower and clamp post (beside the
 *   tape, behind it) -> roller bases + sleeves -> TAPE -> lit frame -> frame marks and holes (moving,
 *   clipped to the straight run) -> roller tops -> reel tops -> clamp post upper length + cap -> clamp
 *   carriage (moving) -> head upper course + windows + cap + slider (moving) -> pin tower upper course +
 *   pins (moving, clipped at their collars) -> verdict lamp.
 * Everything drawn after the tape is above its top edge or in front of its face, so it can only cover
 * the tape where it really is nearer; everything before it is behind its face or below its bottom.
 */
import { artOf, benchBase, k, part, textSlot } from "../build/helpers.ts";
import type { FigureArt } from "../runtime/types.ts";
import { CLIENTS, DROP, FRAMES, holeSlots, LIFT, PINS, PITCH, SLIDE, WORDS, type Track } from "./model.ts";

type P2 = [number, number];
type P3 = [number, number, number];

const W = 600;
const H = 380;

// Bench and deck.
const PLATE: k.Plan = { x: -90, y: -70, w: 180, d: 130, r: 10 };
const DECK: k.Plan = { x: -82, y: -62, w: 164, d: 100, r: 8 };
const DECK_FRONT = DECK.y + DECK.d;
const PLINTH = 2.5;
const CASE_TOP = 16;
const FACE: k.Plan = k.insetPlan(DECK, 4.5);
const DT = CASE_TOP + 0.8; // deck top: the faceplate

// Tape: a ribbon on edge, as wide as the reel packs.
const ZT0 = DT + 3.6;
const TW = 12;
const ZT1 = ZT0 + TW;
const TT = 0.8; // thickness
const TY = 24; // front face of the straight run
const RUN = 46; // rollers at +-RUN
const ROLL_R = 4;
const ROLL_Y = TY - TT - ROLL_R;
const A: P2 = [-RUN, ROLL_Y];
const B: P2 = [RUN, ROLL_Y];
const FLANGE_T = 1.2;

// Reels.
const REEL_R = 23;
const SUPPLY: P2 = [-54, -34];
const TAKEUP: P2 = [54, -34];
const PACK_SUPPLY = 16.5;
const PACK_TAKEUP = 11.5;

// Head: a block behind the tape, in two courses: the lower one beside the tape, the upper one above its
// top edge carrying the windows over the frame it reads; a cap, and a pin block on the cap's back half.
const HEAD: k.Plan = { x: -16, y: 4, w: 32, d: TY - TT - 0.6 - 4, r: 1.5 };
const HEAD_FRONT = HEAD.y + HEAD.d;
const HEAD_SPLIT = ZT1 + 1;
const HEAD_TOP = 52;
const CAP_TOP = HEAD_TOP + 3.5;
const WIN_Z0 = ZT1 + 3;
const WIN_Z1 = WIN_Z0 + 14;

// Feeler pins: a pin tower right of the head and behind the tape, in two courses like the head, a collar per
// pin, and the verdict lamp at its end.
const TOWER: k.Plan = { x: 25, y: -6, w: 34, d: 9, r: 1.5 };
const TOWER_SPLIT = ZT1 + 1;
const TOWER_TOP = 50;
const COLLAR_TOP = TOWER_TOP + 2;
const PIN_Y = TOWER.y + TOWER.d / 2;
const PIN_X = Array.from({ length: PINS }, (_, i) => TOWER.x + 4 + i * 6.2);
const ROD_R = 1.4;
const PIN_R = 2.4;
const LAMP: P2 = [TOWER.x + 29.6, PIN_Y];

// Clamp on its post, left of the head; drawn UP (rest), drops DROP onto the tape's top edge.
const POST: P2 = [-31.5, 10];
const POST_SPLIT = ZT1 + 1;
const POST_TOP = 74;
const CARRIAGE: k.Plan = { x: -40, y: 14.6, w: 21, d: TY + 4.6 - 14.6, r: 1.6 };
const CAR_FRONT = CARRIAGE.y + CARRIAGE.d;
const CAR_Z = WIN_Z0 - 1.6 + DROP; // carriage bottom at rest (UP)
const CAR_TOP = CAR_Z + 17.4;
const JAW: k.Plan = { x: CARRIAGE.x + CARRIAGE.w / 2 - 5, y: TY - TT - 1.6, w: 10, d: TT + 1.6 + 2.2, r: 0.8 };
const JAW_BITE = 3.2; // how far the jaw comes down over the tape face

const S = k.solidSvg;
const L = k.lineSvg;
const D = k.dotsSvg;

export default function build(): FigureArt {
  const P = k.fitProjection(
    [...k.boxCorners(PLATE, -15, 0), [PIN_X[0]!, PIN_Y, COLLAR_TOP + LIFT + 3], [POST[0], POST[1], POST_TOP + 4], [TAKEUP[0] + REEL_R, TAKEUP[1], 40], [SUPPLY[0], SUPPLY[1] - REEL_R, 40]],
    W,
    H,
    { pad: 40, azimuth: 52 },
  );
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
  // A digit window: the text sits on the window's back plane, centred; widest value one digit (counter two).
  const digits = (id: string, initial: string, x0: number, x1: number, z0: number, z1: number, y: number, wrap = (svg: string) => svg): string => {
    const size = (z1 - z0) * 0.72;
    return recess(y, x0, x1, z0, z1, 1.2, 1.4, (back) => wrap(textSlot(id, back, initial, { size, x: (x0 + x1) / 2, y: -((z0 + z1) / 2 - size * 0.36), tone: "hi" })));
  };

  const out: string[] = [];

  // ---- base ----------------------------------------------------------------------------------------
  out.push(benchBase(P, PLATE, { ruler: false, label: false }));
  // Ruler strip along the plate's front edge, label plate to its right (placed so they never meet).
  const RULER: k.Plan = { x: PLATE.x + 14, y: PLATE.y + PLATE.d - 14, w: 88, d: 7, r: 1 };
  out.push(S(k.slabOf(RULER, 0, 0.6, P, 3), { tone: "lo", crease: "none" }));
  const ticks = k.topTicks(RULER.x + 4, RULER.x + RULER.w - 4, 4, 5, RULER.y + 0.8, 0.6, [2, 3.6], P);
  out.push(L(ticks.minor, { tone: "lo" }), L(ticks.major, { tone: "mid" }));
  out.push(D([at([RULER.x + 2, RULER.y + 3.5, 0.6]), at([RULER.x + RULER.w - 2, RULER.y + 3.5, 0.6])], { size: 0.42 }));
  const LABEL: k.Plan = { x: PLATE.x + PLATE.w - 68, y: PLATE.y + PLATE.d - 16, w: 52, d: 10, r: 1.2 };
  out.push(S(k.slabOf(LABEL, 0, 0.8, P, 3), { tone: "lo", crease: "none" }));
  out.push(L(k.planOutline(k.insetPlan(LABEL, 1.4), 0.8, P, 3), { tone: "faint" }));
  out.push(L([16, 30, 24].map((len, i) => k.lineOnTop([LABEL.x + 5, LABEL.y + 2.8 + i * 2.2], [LABEL.x + 5 + len, LABEL.y + 2.8 + i * 2.2], 0.8, P)).join(""), { tone: "lo", free: true }));
  out.push(D([at([LABEL.x + LABEL.w - 4, LABEL.y + 3, 0.8]), at([LABEL.x + LABEL.w - 4, LABEL.y + LABEL.d - 3, 0.8])], { size: 0.42 }));

  // ---- deck: plinth, case with a seam, faceplate with screws, vents, line counter with reset key -------
  out.push(halo(DECK, 0, 8));
  out.push(S(k.slabOf(k.insetPlan(DECK, 2.5), 0, PLINTH, P, 8), { tone: "lo" }));
  out.push(S(k.slabOf(DECK, PLINTH, CASE_TOP - PLINTH, P, 8, 1.2), { tone: "mid", inner: L(k.sideSeam(DECK, 6, P, 8), { tone: "faint" }) }));
  out.push(S(k.slabOf(FACE, CASE_TOP, DT - CASE_TOP, P, 6, 0.5), { tone: "mid" }));
  out.push(screws(FACE, 5, DT));
  const vents = (x0: number): string => `<g transform="${planeOf(DECK_FRONT)}">${L(Array.from({ length: 9 }, (_, i) => flat(x0 + i * 3.6, 7.5, x0 + 1.4 + i * 3.6, 13, 0.7, 3)).join(""), { tone: "lo" })}</g>`;
  out.push(vents(-72), vents(40));
  // Line counter: a bezel on the deck front under the head, a two-digit window, a reset key.
  const BEZEL: k.Plan = { x: -14, y: DECK_FRONT, w: 28, d: 1.4, r: 0.8 };
  out.push(S(k.slabOf(BEZEL, 3.4, 11, P, 3, 0.4), { tone: "mid" }));
  out.push(digits("counter", "01", -10, 5.6, 4.8, 13.4, DECK_FRONT + BEZEL.d));
  out.push(S(k.slabOf({ x: 7.6, y: DECK_FRONT + BEZEL.d, w: 3.8, d: 1.2, r: 0.7 }, 7, 4, P, 3), { tone: "mid" }));
  // Transport keys on the faceplate's front strip, right of the run.
  for (const x of [55, 66.5]) {
    const key: k.Plan = { x, y: 26.5, w: 10, d: 6, r: 1 };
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

  // ---- lower courses behind the tape: head, pin tower, clamp post ------------------------------------------
  out.push(S(k.slabOf(HEAD, DT, HEAD_SPLIT - DT, P, 4, 0), { tone: "mid" }));
  out.push(S(k.slabOf(TOWER, DT, TOWER_SPLIT - DT, P, 4, 0), { tone: "mid" }));
  out.push(L(k.ring(POST[0], POST[1], 5, DT, P, 20), { tone: "lo" }) + D(k.circleRing(POST[0], POST[1], 4.2, 3).map(([x, y]) => at([x, y, DT])), { size: 0.4 }));
  out.push(S(k.cylinder(POST[0], POST[1], 3.3, DT, POST_SPLIT - DT, P, 20), { tone: "mid", crease: "none" }));

  // ---- rollers: base and sleeve ------------------------------------------------------------------------
  for (const c of [A, B]) {
    out.push(S(k.cylinder(c[0], c[1], 6.2, DT, ZT0 - DT, P, 20, 0.3), { tone: "mid" }));
    out.push(S(k.cylinder(c[0], c[1], ROLL_R, ZT0, TW, P, 18), { tone: "mid", crease: "none" }));
  }

  // ---- the tape: supply pack -> roller A -> straight run -> roller B -> take-up pack ----------------------
  out.push(S(k.extrude(ribbon(facing), ZT0, TW, P, { convex: false }), { tone: "hi", crease: "lo" }));
  // The lit frame: the one in front of the head.
  const FY = TY + 0.35;
  out.push(S(k.slabOf({ x: -PITCH / 2, y: TY, w: PITCH, d: 0.35, r: 0 }, ZT0, TW, P, 2), { tone: "hi", lit: true }));
  // Frames (a closed border each) and punched holes, drawn for line 1 at the head; they slide +x one PITCH
  // per line. The run's clip hides the frames that are wound on a reel.
  const marks = Array.from({ length: FRAMES }, (_, i) => {
    const c = -i * PITCH;
    return k.pathOf(k.roundedPlan({ x: c - PITCH / 2 + 0.7, y: ZT0 + 0.9, w: PITCH - 1.4, d: TW - 1.8, r: 0.9 }, 3).map(([x, z]) => at([x, FY, z])), true);
  }).join("");
  // Holes are faint until the head has read their frame; a read frame's holes are drawn solid over them.
  const hole = (x: number, z: number, r: number, read: boolean): string => `<path style="fill:var(--anatomy-${read ? "mid" : "faint"})" d="${k.sideRing([x, FY, z], r, "y", P, 14)}"/>`;
  const trackZ: Record<Track, number> = { attempts: ZT0 + 2.8, charges: ZT1 - 2.8 };
  const centre = (frame: number): number => -(frame - 1) * PITCH;
  const holeAt = (frame: number, track: Track, slot: number, read: boolean): string => hole(centre(frame) + (slot - 0.5) * 3.8, trackZ[track], 1.05, read);
  const sprocket = (frame: number, read: boolean): string => hole(centre(frame), (ZT0 + ZT1) / 2, 0.6, read);
  const slots = holeSlots();
  const faint = Array.from({ length: FRAMES }, (_, i) => sprocket(i + 1, false)).join("") +
    slots.map((h) => (h.part ? part(h.part, holeAt(h.frame, h.track, h.slot, false), { className: "fig-hide" }) : holeAt(h.frame, h.track, h.slot, false))).join("");
  const read = Array.from({ length: FRAMES }, (_, i) => {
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
      windows.push(path([...arcPts(8.5, a0, a1), ...arcPts(REEL_R - 3.6, a1, a0)], true));
      for (const r of [pack, pack - 2.6, pack - 5.2].filter((r) => r > 9.5)) layers.push(path(arcPts(r, a0, a1)));
    }
    out.push(
      S(k.cylinder(c[0], c[1], REEL_R, ZT1, FLANGE_T, P, 28, 0.4), {
        tone: "mid",
        inner: `<path class="iso-shade" data-shade="1" d="${windows.join("")}"/>` + L(layers.join(""), { tone: "faint" }) + L(windows.join(""), { tone: "lo" }),
      }),
    );
    out.push(S(k.cylinder(c[0], c[1], 5.6, z, 2.6, P, 20, 0.3), { tone: "mid" }));
    out.push(D([0, 120, 240].map((d) => at([c[0] + 3.8 * Math.cos((d * Math.PI) / 180), c[1] + 3.8 * Math.sin((d * Math.PI) / 180), z + 2.6])), { size: 0.45 }));
    out.push(L(k.ring(c[0], c[1], 1.9, z + 2.6, P, 14), { tone: "mid" }) + D([at([c[0], c[1], z + 2.6])], { size: 0.5, tone: "hi" }));
  }

  // ---- clamp post, upper length, with its cap ----------------------------------------------------------------
  out.push(S(k.cylinder(POST[0], POST[1], 3.3, POST_SPLIT, POST_TOP - POST_SPLIT, P, 20), { tone: "mid", crease: "none", inner: L(k.sideArc(POST[0], POST[1], 3.3, 66, P, 12), { tone: "faint" }) }));
  out.push(S(k.cylinder(POST[0], POST[1], 4.6, POST_TOP, 3, P, 20, 0.4), { tone: "mid" }) + L(k.knurl(POST[0], POST[1], 4.6, POST_TOP, POST_TOP + 3, 24, P, 0.5), { tone: "faint" }));

  // ---- clamp carriage (moving): block on the post, pad over the tape, expected | observed windows ---------
  const car: string[] = [];
  // The jaw: a slotted block under the carriage that comes down over the tape's top edge.
  car.push(S(k.slabOf(JAW, ZT1 - JAW_BITE + DROP, CAR_Z - DROP - ZT1 + JAW_BITE, P, 3, 0.3), { tone: "mid" }));
  car.push(S(k.slabOf(CARRIAGE, CAR_Z, CAR_TOP - CAR_Z, P, 4, 0.6), { tone: "mid" }));
  car.push(screws(CARRIAGE, 3, CAR_TOP, 1.1));
  const cx0 = CARRIAGE.x + 1.6;
  car.push(digits("expected", "", cx0, cx0 + 8.6, WIN_Z0 + DROP, WIN_Z1 + DROP, CAR_FRONT));
  car.push(digits("observed", "", cx0 + 9.2, cx0 + 17.8, WIN_Z0 + DROP, WIN_Z1 + DROP, CAR_FRONT, (svg) => part("observed-lamp", svg, { className: "fig-lamp" })));
  out.push(part("clamp", car.join("")));

  // ---- head, upper course: charges and attempts windows over the frame, cap, client slider -----------------
  out.push(S(k.slabOf(HEAD, HEAD_SPLIT, HEAD_TOP - HEAD_SPLIT, P, 4, 0.5), { tone: "mid" }));
  out.push(D([at([HEAD.x + 2.6, HEAD_FRONT, HEAD_SPLIT + 1.6]), at([-HEAD.x - 2.6, HEAD_FRONT, HEAD_SPLIT + 1.6])], { size: 0.45 }));
  out.push(digits("charges", "0", -13.6, -1.2, WIN_Z0, WIN_Z1, HEAD_FRONT));
  out.push(digits("attempts", "0", 1.2, 13.6, WIN_Z0, WIN_Z1, HEAD_FRONT));
  const CAP: k.Plan = { x: HEAD.x - 1.5, y: HEAD.y - 1.5, w: HEAD.w + 3, d: HEAD.d + 3, r: 2 };
  out.push(S(k.slabOf(CAP, HEAD_TOP, CAP_TOP - HEAD_TOP, P, 5, 0.8), { tone: "mid" }));
  out.push(screws(CAP, 3.4, CAP_TOP, 1.3));
  const SLOT: k.Plan = { x: -SLIDE - 3.4, y: 8.5, w: 2 * SLIDE + 6.8, d: 2.8, r: 1.4 };
  out.push(L(k.planOutline(SLOT, CAP_TOP, P, 4), { tone: "lo" }));
  out.push(D(CLIENTS.map((_, i) => at([(i - 1) * SLIDE, SLOT.y + SLOT.d + 2, CAP_TOP])), { size: 0.55, tone: "mid" }));
  out.push(part("slider", S(k.cylinder(-SLIDE, SLOT.y + SLOT.d / 2, 2.1, CAP_TOP, 3, P, 16, 0.3), { tone: "hi", crease: "lo" })));

  // ---- pin tower, upper course: a tick under each pin, collars, pins (moving, clipped at the hole) ----------
  out.push(S(k.slabOf(TOWER, TOWER_SPLIT, TOWER_TOP - TOWER_SPLIT, P, 4, 0.6), { tone: "mid" }));
  const TF = TOWER.y + TOWER.d; // the tower's front face
  out.push(L(PIN_X.map((x) => k.segment([x, TF, TOWER_TOP], [x, TF, TOWER_TOP - 2.6], P)).join(""), { tone: "mid" }));
  // An access cover on the tower front: a closed outline with a screw at each corner.
  const COVER = { x0: TOWER.x + 3, x1: TOWER.x + TOWER.w - 3, z0: TOWER_SPLIT + 3, z1: TOWER_TOP - 5.4 };
  out.push(`<g transform="${planeOf(TF)}">${L(flat(COVER.x0, COVER.z0, COVER.x1, COVER.z1, 1.6, 4), { tone: "lo" })}</g>`);
  out.push(D([[COVER.x0 + 2, COVER.z0 + 2], [COVER.x1 - 2, COVER.z0 + 2], [COVER.x0 + 2, COVER.z1 - 2], [COVER.x1 - 2, COVER.z1 - 2]].map(([x, z]) => at([x!, TF, z!])), { size: 0.45 }));
  PIN_X.forEach((x, index) => {
    const n = index + 1;
    out.push(S(k.cylinder(x, PIN_Y, 3, TOWER_TOP, COLLAR_TOP - TOWER_TOP, P, 18, 0.3), { tone: "mid" }));
    out.push(L(k.ring(x, PIN_Y, ROD_R + 0.15, COLLAR_TOP, P, 16), { tone: "lo" }));
    // Clip: everything above the front half of the hole, so the rod comes out of its collar.
    const arc: k.Flat[] = Array.from({ length: 17 }, (_, i) => {
      const a = facing - Math.PI / 2 + (i / 16) * Math.PI;
      return at([x + (ROD_R + 0.15) * Math.cos(a), PIN_Y + (ROD_R + 0.15) * Math.sin(a), COLLAR_TOP]);
    });
    const first = arc[0]!;
    const last = arc[arc.length - 1]!;
    const top = Math.min(first[1], last[1]) - 80;
    const clip = k.pathOf([[first[0] - 2, first[1]], ...arc, [last[0] + 2, last[1]], [last[0] + 2, top], [first[0] - 2, top]], true);
    out.push(`<clipPath id="oracle-pin-${n}"><path d="${clip}"/></clipPath>`);
    out.push(`<g clip-path="url(#oracle-pin-${n})">${part(`pin-${n}-rod`, S(k.cylinder(x, PIN_Y, ROD_R, COLLAR_TOP - LIFT - 1, LIFT + 1, P, 16), { tone: "hi", crease: "none" }))}</g>`);
    out.push(part(`pin-${n}`, S(k.cylinder(x, PIN_Y, PIN_R, COLLAR_TOP, 2.8, P, 18, 0.4), { tone: "hi", crease: "lo" }) + D([at([x, PIN_Y, COLLAR_TOP + 2.8])], { size: 0.45, tone: "hi" })));
  });

  // ---- verdict lamp at the tower's end: housing, the red lens, the green lens over it, an ink outline -------
  out.push(S(k.cylinder(LAMP[0], LAMP[1], 3.8, TOWER_TOP, 3.4, P, 20, 0.4), { tone: "mid" }) + L(k.knurl(LAMP[0], LAMP[1], 3.8, TOWER_TOP, TOWER_TOP + 3.4, 24, P, 0.5), { tone: "faint" }));
  const lens = k.cylinder(LAMP[0], LAMP[1], 2.9, TOWER_TOP + 3.4, 3, P, 18, 0.4);
  out.push(part("lamp", S(lens, { tone: "hi", crease: "none" }), { className: "fig-lamp" }));
  out.push(part("lamp-pass", S(lens, { tone: "hi", crease: "none" }), { className: "fig-pass fig-hide" }));
  out.push(`<path class="iso-line iso-edge" data-tone="hi" d="${lens.outline}"/>` + L(lens.crease, { tone: "lo" }));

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

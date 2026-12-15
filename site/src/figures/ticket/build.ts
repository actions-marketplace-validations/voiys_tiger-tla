/**
 * ticket (Learn chapter 2): a short ticket tower with one ticket behind glass and a big counter, between two
 * card readers on posts lettered Alice (left) and Bob (right). Drawn once at rest (Init); model.ts poses it.
 * The shell is the oversell tower's, made shorter and wider for a 3:2 frame that still reads at 358 by 240.
 *
 * World: x across, y toward the front, z up, ~1 unit per px. The tower stands at the origin with its glass
 * front at y = 20; the readers stand at x = ±77. Painter's order, back to front: plate, cables, Alice's
 * reader, tower, Bob's reader (planes x = ±45 separate each reader from the tower; the camera looks from
 * +x +y). Moving parts keep one slot: the ticket sinks into its holder inside the window recess (clipped to
 * the opening and to the holder's slot swept up); each stub rises in a clip swept up from its slot.
 */
import { artOf, benchBase, k, part, textSlot } from "../build/helpers.ts";
import type { FigureArt } from "../runtime/types.ts";
import { RISE, WORDS } from "./model.ts";

const W = 600;
const H = 400;
const AZIMUTH = 55;
const ELEVATION = 28;

const PLATE: k.Plan = { x: -104, y: -32, w: 208, d: 66, r: 9 };

// Tower
const FRONT = 20;
const BODY: k.Plan = { x: -32, y: -20, w: 64, d: 40, r: 3 };
const PLINTH: k.Plan = { x: -35, y: -23, w: 70, d: 46, r: 3 };
const PLINTH_H = 7;
const TOP = 94;
const CORNICE: k.Plan = { x: -35.5, y: -23.5, w: 71, d: 47, r: 3.5 };
const CORNICE_TOP = 100;
const CROWN: k.Plan = { x: -26, y: -16, w: 52, d: 32, r: 3 };
const CROWN_TOP = 103;
const LAMP: k.Plane = [0, 4];

// Window: the ticket stands in a slotted holder behind the glass.
const WIN = { x0: -20, x1: 20, z0: 14, z1: 46, r: 1, depth: 14 };
const BAR = 2.4;
const HOLDER: k.Plan = { x: -18, y: 8.6, w: 32, d: 7, r: 1.2 };
const HOLDER_TOP = 21;
const SLOT: k.Plan = { x: -17, y: 11.2, w: 30, d: 1.8, r: 0.9 };
const TICKET: k.Plan = { x: -16, y: 11.5, w: 26, d: 1.2, r: 0.3 };
const TICKET_H = 14;

// Counter: the biggest thing in the picture; room for "−1" at the digit size.
const BEZEL: k.Plan = { x: -27, y: FRONT, w: 54, d: 3, r: 2 };
const BEZEL_Z = [53, 89] as const;
const DIGITS = { x0: -22, x1: 22, z0: 57, z1: 85, r: 1.6, depth: 2 };
const DIGIT_SIZE = 30;

// Readers
const READERS = [
  { id: "alice", x: -77, y: 2 },
  { id: "bob", x: 77, y: 2 },
] as const;
const HEAD_Z = [40, 72] as const;
const HEAD_W = 32;
const HEAD_D = 18;
const NAME_SIZE = 8;

export default function build(): FigureArt {
  const P = k.fitProjection(
    [
      ...k.boxCorners(PLATE, -15, 0),
      ...k.boxCorners(CORNICE, TOP, CORNICE_TOP),
      [LAMP[0], LAMP[1], 117],
      ...READERS.flatMap((r) => k.boxCorners({ x: r.x - HEAD_W / 2, y: r.y - HEAD_D / 2, w: HEAD_W, d: HEAD_D, r: 2 }, 0, HEAD_Z[1] + RISE)),
    ],
    W,
    H,
    { pad: 30, azimuth: AZIMUTH, elevation: ELEVATION },
  );
  const at = (p: k.Point3): k.Flat => k.iso(p, P);
  const S = k.solidSvg;
  const L = k.lineSvg;
  const D = k.dotsSvg;

  const front = (y: number): string => k.sideMatrix([0, y], 0, P, "left");
  const side = (x: number): string => k.sideMatrix([x, 0], 0, P, "right");
  const rect = (u0: number, z0: number, u1: number, z1: number, r: number, steps = 4): string =>
    k.pathOf(k.roundedPlan({ x: Math.min(u0, u1), y: z0, w: Math.abs(u1 - u0), d: z1 - z0, r }, steps).map(([u, z]) => [u, -z] as k.Flat), true);
  const onFront = (y: number, body: string): string => `<g transform="${front(y)}">${body}</g>`;
  const onSide = (x: number, body: string): string => `<g transform="${side(x)}">${body}</g>`;
  const path = (d: string, tone: k.LineTone = "lo", extra = ""): string => `<path class="iso-line" data-tone="${tone}"${extra} d="${d}"/>`;
  const slot = (d: string, tone: k.LineTone = "lo"): string => `<path class="iso-shade" data-shade="0" d="${d}"/>${path(d, tone)}`;
  /** Text lettered on a face, in the figure's mono: local x along the face, y = -z. */
  const letters = (text: string, x: number, z: number, size: number, tone: k.Tone = "hi"): string =>
    `<text class="iso-face-text" data-tone="${tone}" x="${x}" y="${-z}" font-size="${size}" text-anchor="middle">${text}</text>`;

  /** Convex hull of screen points (the clip of a part that slides out of a slot). */
  const hull = (points: k.Flat[]): string => {
    const pts = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const cross = (o: k.Flat, a: k.Flat, b: k.Flat): number => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lower: k.Flat[] = [];
    for (const p of pts) {
      while (lower.length >= 2 && cross(lower[lower.length - 2]!, lower[lower.length - 1]!, p) <= 0) lower.pop();
      lower.push(p);
    }
    const upper: k.Flat[] = [];
    for (const p of pts.reverse()) {
      while (upper.length >= 2 && cross(upper[upper.length - 2]!, upper[upper.length - 1]!, p) <= 0) upper.pop();
      upper.push(p);
    }
    return k.pathOf([...lower.slice(0, -1), ...upper.slice(0, -1)], true);
  };
  /** The screen region of a slot at height z swept straight up: a part rising out of the slot shows only there. */
  const sweepUp = (plan: k.Plan, z: number): string => {
    const ring = k.ringOf(plan, 3);
    return hull([...ring.map(([x, y]) => at([x, y, z])), ...ring.map(([x, y]) => at([x, y, z + 120]))]);
  };

  function recess(id: string, o: { x0: number; x1: number; z0: number; z1: number; r: number; depth: number }, y: number, { back = 1, inside = "", backLines = "" } = {}): string {
    const ring = k.roundedPlan({ x: o.x0, y: o.z0, w: o.x1 - o.x0, d: o.z1 - o.z0, r: o.r }, 4);
    const cx = (o.x0 + o.x1) / 2;
    const cz = (o.z0 + o.z1) / 2;
    const { sinA } = k.cameraOf(P);
    const tops: string[] = [];
    const sides: string[][] = [[], [], [], []];
    ring.forEach(([ax, az], index) => {
      const [bx, bz] = ring[(index + 1) % ring.length]!;
      const length = Math.hypot(bx - ax, bz - az) || 1;
      let [nx, nz] = [(bz - az) / length, -(bx - ax) / length];
      if (nx * (cx - (ax + bx) / 2) + nz * (cz - (az + bz) / 2) < 0) [nx, nz] = [-nx, -nz];
      if (nx <= 0 && nz <= 0) return;
      const quad = k.pathOf([at([ax, y, az]), at([bx, y, bz]), at([bx, y - o.depth, bz]), at([ax, y - o.depth, az])], true);
      if (nz >= nx) tops.push(quad);
      else sides[Math.min(3, Math.max(0, Math.floor(((nx * -sinA + 1) / 2) * 4)))]!.push(quad);
    });
    const shape = rect(o.x0, o.z0, o.x1, o.z1, o.r);
    return [
      `<clipPath id="${id}"><path transform="${front(y)}" d="${shape}"/></clipPath>`,
      `<g clip-path="url(#${id})">`,
      tops.length ? `<path class="iso-top" d="${tops.join("")}"/>` : "",
      ...sides.map((d, shade) => (d.length ? `<path class="iso-shade" data-shade="${shade}" d="${d.join("")}"/>` : "")),
      onFront(y - o.depth, `<path class="iso-shade" data-shade="${back}" d="${shape}"/>${backLines}${path(shape, "faint")}`),
      inside,
      `</g>`,
      onFront(y, path(shape, "lo")),
    ].join("");
  }

  const out: string[] = [];

  // ---- base ------------------------------------------------------------------------------------
  out.push(benchBase(P, PLATE, { ruler: false, label: false }));
  const strip: k.Plan = { x: -60, y: 24.2, w: 120, d: 4.6, r: 1 };
  out.push(S(k.slabOf(strip, 0, 0.6, P, 3), { tone: "lo", crease: "none" }));
  const ticks = k.topTicks(strip.x + 4, strip.x + strip.w - 4, 4, 5, strip.y, 0.6, [1.6, 2.8], P);
  out.push(L(ticks.minor, { tone: "lo" }), L(ticks.major, { tone: "mid" }));

  // ---- cables from the reader bases into the tower (lying on the plate) ----------------------------
  out.push(S(k.slabOf({ x: -69.2, y: 0.8, w: 35, d: 2.4, r: 1.2 }, 0, 1.8, P, 4), { tone: "lo" }));
  out.push(S(k.slabOf({ x: 36.6, y: 0.8, w: 32.6, d: 2.4, r: 1.2 }, 0, 1.8, P, 4), { tone: "lo" }));

  // ---- readers ---------------------------------------------------------------------------------
  function reader(r: (typeof READERS)[number]): string {
    const { x: cx, y: cy, id } = r;
    const o: string[] = [];
    const head: k.Plan = { x: cx - HEAD_W / 2, y: cy - HEAD_D / 2, w: HEAD_W, d: HEAD_D, r: 2.4 };
    const headFront = cy + HEAD_D / 2;
    const headTop = HEAD_Z[1];
    o.push(`<path class="iso-halo" d="${k.haloOf({ x: cx - 9, y: cy - 9, w: 18, d: 18, r: 9 }, 0, 2, P)}"/>`);
    // base flange with four bolts, lower collar, post with a joint, upper collar, yoke
    o.push(S(k.cylinder(cx, cy, 8, 0, 2.4, P, 20, 0.4), { tone: "lo" }));
    const bolts: k.Plane[] = [45, 135, 225, 315].map((deg) => [cx + 5.8 * Math.cos((deg * Math.PI) / 180), cy + 5.8 * Math.sin((deg * Math.PI) / 180)]);
    o.push(D(bolts.map(([x, y]) => at([x, y, 2.4])), { size: 0.5, tone: "mid" }));
    o.push(S(k.cylinder(cx, cy, 4, 2.4, 3.6, P, 18), { tone: "mid" }));
    o.push(S(k.cylinder(cx, cy, 2.8, 6, 28, P, 18), { tone: "mid", crease: "none", inner: L(k.sideArc(cx, cy, 2.8, 20, P, 12), { tone: "faint" }) }));
    o.push(S(k.cylinder(cx, cy, 4, 34, 3, P, 18), { tone: "mid" }));
    o.push(S(k.slabOf({ x: cx - 6, y: cy - 5, w: 12, d: 10, r: 1.5 }, 37, 3, P, 3, 0.4), { tone: "lo" }));
    // head: lit while its buyer is "buying"
    o.push(part(`head-${id}`, S(k.slabOf(head, HEAD_Z[0], HEAD_Z[1] - HEAD_Z[0], P, 4, 1), { tone: "mid", inner: L(k.sideSeam(head, 43.5, P, 4), { tone: "faint" }) }), { className: "fig-lit" }));
    // screen: an empty grey recess; while "buying" an ink panel fills it
    const screen = { x0: cx - 10.5, x1: cx + 10.5, z0: 57, z1: 69, r: 1.4, depth: 1.6 };
    o.push(
      recess(`ticket-screen-${id}`, screen, headFront, {
        back: 0,
        backLines: part(`screen-${id}`, `<path class="iso-face-text" data-tone="hi" d="${rect(screen.x0 + 1.2, screen.z0 + 1.2, screen.x1 - 1.2, screen.z1 - 1.2, 0.8)}"/>`, { className: "fig-hide" }),
      }),
    );
    o.push(D([at([cx - 14, headFront, 69.6]), at([cx + 14, headFront, 69.6])], { size: 0.45, tone: "mid" }));
    // name plate, lettered
    const plate: k.Plan = { x: cx - 14.5, y: headFront, w: 29, d: 0.8, r: 0.5 };
    o.push(S(k.slabOf(plate, 44.4, 9.6, P, 2, 0.3), { tone: "mid" }));
    o.push(onFront(headFront + 0.8, letters(WORDS.names[id], cx, 46.4, NAME_SIZE)));
    // card-swipe bezel on the +x side
    const swipe: k.Plan = { x: cx + HEAD_W / 2, y: cy - 6, w: 1.4, d: 12, r: 0.7 };
    o.push(S(k.slabOf(swipe, 48, 6, P, 3, 0.3), { tone: "mid" }));
    o.push(onSide(swipe.x + swipe.w, slot(rect(-(cy + 4.6), 50.4, -(cy - 4.6), 51.6, 0.6, 3))));
    // stub slot on top and the stub that rises out of it when the buyer is "done"
    const slotPlan: k.Plan = { x: cx - 9, y: cy - 2.2, w: 18, d: 1.8, r: 0.9 };
    o.push(S(k.slabOf({ x: cx - 11.5, y: cy - 4.4, w: 23, d: 6.2, r: 1.6 }, headTop, 0.8, P, 3, 0.3), { tone: "mid", crease: "faint" }));
    o.push(slot(k.planOutline(slotPlan, headTop + 0.8, P, 3)));
    o.push(D([at([cx - 12, cy - 6, headTop]), at([cx + 12, cy - 6, headTop])], { size: 0.45, tone: "mid" }));
    const stub: k.Plan = { x: cx - 8, y: cy - 1.9, w: 16, d: 1.2, r: 0.2 };
    const sz0 = headTop - RISE - 4;
    const printY = stub.y + stub.d;
    const print = [
      [-5.6, 4.4, 3],
      [-5.6, 1.4, 5.8],
      [-5.6, 5.2, 8.6],
    ]
      .map(([u0, u1, down]) => k.segment([cx + u0!, printY, headTop - down!], [cx + u1!, printY, headTop - down!], P))
      .join("");
    const perforation = Array.from({ length: 9 }, (_, i) => at([cx - 6.4 + i * 1.6, printY, headTop - 12.6]));
    o.push(
      `<clipPath id="ticket-stub-${id}"><path d="${sweepUp(slotPlan, headTop + 0.8)}"/></clipPath><g clip-path="url(#ticket-stub-${id})">` +
        part(`stub-${id}`, S(k.slabOf(stub, sz0, headTop - sz0, P, 2), { tone: "hi" }) + L(print, { tone: "lo", free: true }) + D(perforation, { size: 0.4, tone: "mid" }), { className: "fig-lamp" }) +
        `</g>`,
    );
    return o.join("");
  }

  out.push(reader(READERS[0]));

  // ---- tower -----------------------------------------------------------------------------------
  out.push(`<path class="iso-halo" d="${k.haloOf(PLINTH, 0, 6, P)}"/>`);
  out.push(S(k.slabOf(PLINTH, 0, PLINTH_H, P, 4, 0.6), { tone: "lo" }));
  out.push(onFront(PLINTH.y + PLINTH.d, path(Array.from({ length: 7 }, (_, i) => rect(-18.8 + i * 6, 2, -17.2 + i * 6, 5.4, 0.8, 3)).join(""), "faint")));
  out.push(S(k.slabOf({ x: 35, y: -1.6, w: 1.8, d: 7.2, r: 1 }, 0.6, 5.6, P, 3, 0.3), { tone: "mid" }));
  // body: door seam, hinges, side vents, data plate, lock plate
  out.push(S(k.slabOf(BODY, PLINTH_H, TOP - PLINTH_H, P, 4, 1), { tone: "mid" }));
  out.push(onFront(FRONT, path(rect(-28.6, 10, 28.6, 91.6, 2), "faint")));
  for (const z of [16, 76]) out.push(S(k.cylinder(BODY.x + 0.4, FRONT + 0.4, 1.3, z, 8, P, 16), { tone: "mid", inner: L(k.sideArc(BODY.x + 0.4, FRONT + 0.4, 1.3, z + 4, P, 8), { tone: "faint" }) }));
  out.push(onSide(BODY.x + BODY.w, path(Array.from({ length: 6 }, (_, i) => rect(14 - i * 4, 66, 12.4 - i * 4, 84, 0.8, 3)).join(""), "faint")));
  out.push(S(k.slabOf({ x: 32, y: -13, w: 0.8, d: 20, r: 0.6 }, 22, 12, P, 3), { tone: "lo", crease: "none" }));
  out.push(onSide(32.8, path([14, 9, 12].map((len, i) => `M-4 ${-(31 - i * 3)}h${len}`).join(""), "lo", ' data-free=""')));
  out.push(D([at([32.8, -11.2, 28]), at([32.8, 5.2, 28])], { size: 0.45, tone: "mid" }));
  out.push(S(k.slabOf({ x: 25, y: FRONT, w: 2.4, d: 1, r: 0.5 }, 24, 10, P, 2, 0.3), { tone: "mid" }));
  out.push(D([at([26.2, FRONT + 1, 30.4])], { size: 0.55, tone: "hi" }));
  out.push(L(k.segment([26.2, FRONT + 1, 30.4], [26.2, FRONT + 1, 28.2], P), { tone: "hi", free: "end" }));

  // window recess: the holder on the floor and the ticket standing in its slot
  const holder = S(k.slabOf(HOLDER, WIN.z0, HOLDER_TOP - WIN.z0, P, 3, 0.4), { tone: "mid" }) + slot(k.planOutline(SLOT, HOLDER_TOP, P, 3));
  const ticketPaths = k.slabOf(TICKET, HOLDER_TOP - 4, TICKET_H + 4, P, 2, 0.3);
  const tFront = TICKET.y + TICKET.d;
  const tTop = HOLDER_TOP + TICKET_H;
  const ticketLines =
    L(k.pathOf(k.roundedPlan({ x: TICKET.x + 2.2, y: HOLDER_TOP + 2.2, w: 15, d: TICKET_H - 4.4, r: 0.8 }, 3).map(([x, z]) => at([x, tFront, z])), true), { tone: "lo" }) +
    L([3.8, 6.4, 9].map((down, i) => k.segment([TICKET.x + 4.4, tFront, tTop - down], [TICKET.x + 14.6 - i * 3, tFront, tTop - down], P)).join(""), { tone: "lo", free: true }) +
    D(Array.from({ length: 6 }, (_, i) => at([TICKET.x + 20.4, tFront, HOLDER_TOP + 2.2 + i * 1.9])), { size: 0.4, tone: "mid" });
  const ticket = `<clipPath id="ticket-holder"><path d="${sweepUp(SLOT, HOLDER_TOP)}"/></clipPath><g clip-path="url(#ticket-holder)">${part("ticket", S(ticketPaths, { tone: "hi" }) + ticketLines)}</g>`;
  out.push(recess("ticket-window", WIN, FRONT, { back: 1, inside: holder + ticket }));

  // window frame: tray lip, stiles, top rail; screws
  const bar = (plan: k.Plan, z0: number, z1: number): string => S(k.slabOf(plan, z0, z1 - z0, P, 2, 0.4), { tone: "mid" });
  out.push(bar({ x: -23, y: FRONT, w: 46, d: 4.2, r: 0.6 }, 10, 17));
  out.push(bar({ x: -23, y: FRONT, w: 3, d: BAR, r: 0.4 }, 17, 46));
  out.push(bar({ x: 20, y: FRONT, w: 3, d: BAR, r: 0.4 }, 17, 46));
  out.push(bar({ x: -23, y: FRONT, w: 46, d: BAR, r: 0.4 }, 46, 49));
  out.push(D([at([-21.5, FRONT + BAR, 47.5]), at([21.5, FRONT + BAR, 47.5]), at([-20.8, FRONT + 4.2, 13.5]), at([20.8, FRONT + 4.2, 13.5])], { size: 0.45, tone: "mid" }));

  // counter: bezel, deep digit window (red digits at the violation), screws, reset knob
  out.push(S(k.slabOf(BEZEL, BEZEL_Z[0], BEZEL_Z[1] - BEZEL_Z[0], P, 3, 0.6), { tone: "mid" }));
  const digits = textSlot("counter", "", "1", { size: DIGIT_SIZE, x: 0, y: -(DIGITS.z0 + 3.4) }).replace('<g transform="">', "<g>");
  out.push(
    recess("ticket-counter", DIGITS, FRONT + BEZEL.d, {
      back: 0,
      backLines: path(`M${DIGITS.x0} ${-(DIGITS.z0 + 2.4)}H${DIGITS.x1}M${DIGITS.x0} ${-(DIGITS.z1 - 2.4)}H${DIGITS.x1}`, "faint") + part("counter", digits, { className: "fig-lamp" }),
    }),
  );
  out.push(D([[-24.6, 55.4], [24.6, 55.4], [-24.6, 86.6], [24.6, 86.6]].map(([x, z]) => at([x!, FRONT + BEZEL.d, z!])), { size: 0.45, tone: "mid" }));
  out.push(S(k.cylinder(21, FRONT + 1.5, 1.3, BEZEL_Z[1], 2.4, P, 16), { tone: "mid", inner: L(k.knurl(21, FRONT + 1.5, 1.3, BEZEL_Z[1], BEZEL_Z[1] + 2.4, 16, P, 0.3), { tone: "lo" }) }));

  // cornice with corner screws, crown with vent slots, lamp (red at the violation)
  out.push(S(k.slabOf(CORNICE, TOP, CORNICE_TOP - TOP, P, 4, 1), { tone: "mid" }));
  const screws = k.corners(CORNICE, 4.5);
  out.push(L(screws.map(([x, y]) => k.ring(x, y, 1.8, CORNICE_TOP, P, 14)).join(""), { tone: "lo" }));
  out.push(D(screws.map(([x, y]) => at([x, y, CORNICE_TOP])), { size: 0.45, tone: "mid" }));
  out.push(S(k.slabOf(CROWN, CORNICE_TOP, CROWN_TOP - CORNICE_TOP, P, 4, 0.6), { tone: "mid" }));
  out.push(L(Array.from({ length: 5 }, (_, i) => k.planOutline({ x: -16 + i * 6.4, y: -13, w: 2.4, d: 9, r: 1.2 }, CROWN_TOP, P, 3)).join(""), { tone: "faint" }));
  out.push(S(k.cylinder(LAMP[0], LAMP[1], 6.5, CROWN_TOP, 3, P, 20, 0.4), { tone: "lo" }));
  out.push(part("lamp", S(k.cylinder(LAMP[0], LAMP[1], 4.8, CROWN_TOP + 3, 9, P, 20), { tone: "hi", crease: "lo", inner: L(k.sideArc(LAMP[0], LAMP[1], 4.8, CROWN_TOP + 7.5, P, 12), { tone: "faint" }) }), { className: "fig-lamp" }));
  out.push(S(k.cylinder(LAMP[0], LAMP[1], 5.6, CROWN_TOP + 12, 2.4, P, 20, 0.4), { tone: "mid" }));

  out.push(reader(READERS[1]));

  const svg = k.figureSvg({ width: W, height: H, label: WORDS.drawing, body: out.join("") });
  return artOf(svg, P);
}

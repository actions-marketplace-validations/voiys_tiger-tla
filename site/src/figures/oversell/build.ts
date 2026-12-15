/**
 * Fig 4 · oversell: a vending tower with one item behind glass and two card readers on posts.
 * Drawn once at rest (state: Init); model.ts poses it. Parts list and mapping: top of model.ts.
 *
 * World: x across, y toward the front, z up, ~1 unit per px. The tower stands at the origin with its
 * glass front at y = 22; Alice's reader is at x = -70, Bob's at x = +70. Painter's order, back to
 * front: plate, cables, Alice's reader, tower, Bob's reader (a plane x = ±45 separates each reader
 * from the tower, and the camera looks from +x +y).
 * Moving parts keep one slot for their whole travel: the item and the gate live inside the window
 * recess (clipped to the opening in the glass plane, behind the frame bars); each receipt lives in a
 * clip swept up from its slot; each shutter in a clip swept forward from its housing's mouth.
 */
import { artOf, benchBase, k, part, textSlot } from "../build/helpers.ts";
import type { FigureArt } from "../runtime/types.ts";
import { RISE, WORDS } from "./model.ts";

const W = 600;
const H = 540;
const AZIMUTH = 55;

const PLATE: k.Plan = { x: -96, y: -38, w: 192, d: 86, r: 10 };

// Tower
const FRONT = 22;
const BODY: k.Plan = { x: -30, y: -22, w: 60, d: 44, r: 3 };
const PLINTH: k.Plan = { x: -33, y: -25, w: 66, d: 50, r: 3 };
const PLINTH_H = 10;
const TOP = 150;
const CORNICE: k.Plan = { x: -33.5, y: -25.5, w: 67, d: 51, r: 3.5 };
const CROWN: k.Plan = { x: -24, y: -18, w: 48, d: 36, r: 3 };
const CROWN_Z = 156;
const CROWN_TOP = 160;
const LAMP: k.Plane = [0, 5];

// Window: an opening in the glass plane with a recess behind it; the item falls inside it.
const WIN = { x0: -21, x1: 21, z0: 24, z1: 118, r: 1, depth: 20 };
const BACK = FRONT - WIN.depth;
const BAR = 2.4; // frame bars stand this far proud of the glass
const MULLION = [60, 63.5] as const;
const SHELF = 80; // top of the gate: the item stands here
const ITEM: k.Plan = { x: -11, y: 6.5, w: 16, d: 10, r: 1 };
const ITEM_H = 22;
const GATE: k.Plan = { x: -11, y: 6.5, w: 34, d: 12, r: 0.4 };
const HOUSING: k.Plan = { x: 9, y: 5, w: 12.6, d: 17, r: 0.5 };

// Counter
const BEZEL: k.Plan = { x: -14, y: FRONT, w: 28, d: 3, r: 1.5 };
const BEZEL_Z = [124, 147] as const;
const DIGITS = { x0: -8, x1: 8, z0: 128.5, z1: 143.5, r: 1.2, depth: 1.6 };

// Readers
const READERS = [
  { id: "alice", x: -70, y: 8 },
  { id: "bob", x: 70, y: 8 },
] as const;
const HEAD_Z = [58, 90] as const;
const HEAD_W = 30;
const HEAD_D = 20;

export default function build(): FigureArt {
  const P = k.fitProjection(
    [
      ...k.boxCorners(PLATE, -15, 0),
      ...k.boxCorners(CORNICE, TOP, CROWN_Z),
      [LAMP[0], LAMP[1], 176],
      ...READERS.flatMap((r) => k.boxCorners({ x: r.x - HEAD_W / 2, y: r.y - HEAD_D / 2, w: HEAD_W, d: HEAD_D, r: 2 }, 0, HEAD_Z[1] + RISE)),
    ],
    W,
    H,
    { pad: 30, azimuth: AZIMUTH },
  );
  const at = (p: k.Point3): k.Flat => k.iso(p, P);
  const S = k.solidSvg;
  const L = k.lineSvg;
  const D = k.dotsSvg;

  /** A transform onto the vertical face at y (local u = x, v = -z). */
  const front = (y: number): string => k.sideMatrix([0, y], 0, P, "left");
  /** A transform onto the vertical face at x (local u = -y, v = -z). */
  const side = (x: number): string => k.sideMatrix([x, 0], 0, P, "right");
  /** Rounded rectangle in a face's local coordinates, from world spans (a = x on a front face, -y on a side). */
  const rect = (u0: number, z0: number, u1: number, z1: number, r: number, steps = 4): string =>
    k.pathOf(k.roundedPlan({ x: Math.min(u0, u1), y: z0, w: Math.abs(u1 - u0), d: z1 - z0, r }, steps).map(([u, z]) => [u, -z] as k.Flat), true);
  const onFront = (y: number, body: string): string => `<g transform="${front(y)}">${body}</g>`;
  const onSide = (x: number, body: string): string => `<g transform="${side(x)}">${body}</g>`;
  const path = (d: string, tone: k.LineTone = "lo", extra = ""): string => `<path class="iso-line" data-tone="${tone}"${extra} d="${d}"/>`;
  const slot = (d: string, tone: k.LineTone = "lo"): string => `<path class="iso-shade" data-shade="0" d="${d}"/>${path(d, tone)}`;

  /** A solid split in two so a red fill keeps its ink outline: the fills (inside a fig-lamp part) and the lines. */
  const fills = (paths: k.SolidPaths, lit = false): string =>
    `<g class="iso-solid"${lit ? " data-lit" : ""}><path class="iso-fill" d="${paths.fill}"/>${paths.shades.map((d, shade) => (d ? `<path class="iso-shade" data-shade="${shade}" d="${d}"/>` : "")).join("")}<path class="iso-top" d="${paths.top}"/></g>`;
  const inks = (paths: k.SolidPaths, tone: k.Tone, crease: k.Tone = "faint", inner = ""): string =>
    `<g class="iso-solid">${paths.crease ? `<path class="iso-line iso-crease" data-tone="${crease}" d="${paths.crease}"/>` : ""}${inner}<path class="iso-line iso-edge" data-tone="${tone}" d="${paths.outline}"/></g>`;

  /**
   * A recess behind an opening in the front face at y: the visible walls (left, floor), the back,
   * then `inside`, all clipped to the opening in the face plane; the opening's rim on top.
   */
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
  out.push(benchBase(P, PLATE));

  // ---- cables from the reader bases into the tower (lying on the plate) ----------------------------
  out.push(S(k.slabOf({ x: -62.2, y: 6.8, w: 30, d: 2.4, r: 1.2 }, 0, 1.8, P, 4), { tone: "lo" }));
  out.push(S(k.slabOf({ x: 34.6, y: 6.8, w: 27.6, d: 2.4, r: 1.2 }, 0, 1.8, P, 4), { tone: "lo" }));

  // ---- readers ---------------------------------------------------------------------------------
  function reader(r: (typeof READERS)[number]): string {
    const { x: cx, y: cy, id } = r;
    const o: string[] = [];
    const head: k.Plan = { x: cx - HEAD_W / 2, y: cy - HEAD_D / 2, w: HEAD_W, d: HEAD_D, r: 2.4 };
    const headFront = cy + HEAD_D / 2;
    const headTop = HEAD_Z[1];
    o.push(`<path class="iso-halo" d="${k.haloOf({ x: cx - 9, y: cy - 9, w: 18, d: 18, r: 9 }, 0, 2, P)}"/>`);
    // base flange with four bolts, lower collar, post, upper collar, yoke
    o.push(S(k.cylinder(cx, cy, 8, 0, 2.4, P, 20, 0.4), { tone: "lo" }));
    const bolts: k.Plane[] = [45, 135, 225, 315].map((deg) => [cx + 5.8 * Math.cos((deg * Math.PI) / 180), cy + 5.8 * Math.sin((deg * Math.PI) / 180)]);
    o.push(D(bolts.map(([x, y]) => at([x, y, 2.4])), { size: 0.5, tone: "mid" }));
    o.push(S(k.cylinder(cx, cy, 4, 2.4, 3.6, P, 18), { tone: "mid" }));
    o.push(S(k.cylinder(cx, cy, 2.8, 6, 46, P, 18), { tone: "mid", crease: "none", inner: L(k.sideArc(cx, cy, 2.8, 30, P, 12), { tone: "faint" }) }));
    o.push(S(k.cylinder(cx, cy, 4, 52, 3, P, 18), { tone: "mid" }));
    o.push(S(k.slabOf({ x: cx - 6, y: cy - 5, w: 12, d: 10, r: 1.5 }, 55, 3, P, 3, 0.4), { tone: "lo" }));
    // head: display window, keypad, receipt slot; card-swipe bezel on its +x side
    const keypad: string[] = [];
    for (let row = 0; row < 3; row++) for (let col = 0; col < 3; col++) keypad.push(rect(cx - 6.3 + col * 4.5, 61.6 + row * 2.9, cx - 2.7 + col * 4.5, 63.8 + row * 2.9, 0.6, 2));
    const slotPlan: k.Plan = { x: cx - 9, y: cy + 0.6, w: 18, d: 1.6, r: 0.8 };
    o.push(
      S(k.slabOf(head, HEAD_Z[0], HEAD_Z[1] - HEAD_Z[0], P, 4, 1), {
        tone: "mid",
        inner: L(k.sideSeam(head, 61.5, P, 4), { tone: "faint" }),
      }),
    );
    o.push(onFront(headFront, path(keypad.join(""), "lo")));
    o.push(slot(k.planOutline(slotPlan, headTop, P, 3)));
    o.push(
      recess(`oversell-display-${id}`, { x0: cx - 9, x1: cx + 9, z0: 72, z1: 86, r: 1.4, depth: 1.6 }, headFront, {
        back: 0,
        backLines: textSlot(`display-${id}`, "", "", { size: 12, x: cx, y: -74.6 }).replace("<g transform=\"\">", "<g>"),
      }),
    );
    o.push(D([at([cx - 12.6, headFront, 87.4]), at([cx + 12.6, headFront, 87.4])], { size: 0.45, tone: "mid" }));
    const swipe: k.Plan = { x: cx + HEAD_W / 2, y: cy - 7, w: 1.4, d: 14, r: 0.7 };
    o.push(S(k.slabOf(swipe, 63, 6, P, 3, 0.3), { tone: "mid" }));
    o.push(onSide(swipe.x + swipe.w, slot(rect(-(cy + 5.6), 65.4, -(cy - 5.6), 66.6, 0.6, 3))));
    // printer housing at the back of the top; the sold-out shutter slides forward out of its mouth over the slot
    const housing: k.Plan = { x: cx - 11, y: cy - 9.6, w: 22, d: 8, r: 1 };
    const mouthY = housing.y + housing.d;
    o.push(S(k.slabOf(housing, headTop, 4.6, P, 3, 0.4), { tone: "mid" }));
    o.push(onFront(mouthY, slot(rect(cx - 10.4, headTop, cx + 10.4, headTop + 1.8, 0.3, 2))));
    o.push(D([at([cx - 8.6, housing.y + 3.6, headTop + 4.6]), at([cx + 8.6, housing.y + 3.6, headTop + 4.6])], { size: 0.45, tone: "mid" }));
    const receipt: k.Plan = { x: cx - 8, y: cy + 0.8, w: 16, d: 1.2, r: 0.2 };
    const rz0 = headTop - RISE - 4;
    const rz1 = headTop;
    const receiptPaths = k.slabOf(receipt, rz0, rz1 - rz0, P, 2);
    const printY = receipt.y + receipt.d;
    const print = [
      [-6, 5, 2.6],
      [-6, 2, 5.4],
      [-6, 6, 8.2],
      [-6, 3.5, 11],
      [-6, 6, 15.4],
    ]
      .map(([u0, u1, down]) => k.segment([cx + u0!, printY, rz1 - down!], [cx + u1!, printY, rz1 - down!], P))
      .join("");
    const hull = (points: k.Flat[]): string => {
      // convex hull of the slot swept straight up, in screen space (the receipt is visible only above its slot)
      const pts = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
      const cross = (o2: k.Flat, a: k.Flat, b: k.Flat): number => (a[0] - o2[0]) * (b[1] - o2[1]) - (a[1] - o2[1]) * (b[0] - o2[0]);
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
    const slotCorners = k.ringOf(slotPlan, 3);
    const sweep = hull([...slotCorners.map(([x, y]) => at([x, y, headTop])), ...slotCorners.map(([x, y]) => at([x, y, headTop + 80]))]);
    // parked 3 behind the mouth, so no part of it shows through the opening
    const shutter: k.Plan = { x: cx - 10.2, y: mouthY - 8.4, w: 20.4, d: 5.4, r: 0.6 };
    const mouth = [cx - 10.4, cx + 10.4].flatMap((x) => [headTop, headTop + 1.8].flatMap((z): k.Flat[] => [at([x, mouthY, z]), at([x, mouthY + 30, z])]));
    o.push(
      `<clipPath id="oversell-shutter-${id}"><path d="${hull(mouth)}"/></clipPath><g clip-path="url(#oversell-shutter-${id})">` +
        part(
          `shutter-${id}`,
          S(k.slabOf(shutter, headTop + 0.2, 1.4, P, 2, 0.3), { tone: "hi" }) + L(k.planOutline({ x: cx - 4, y: shutter.y + shutter.d - 2.4, w: 8, d: 1.2, r: 0.6 }, headTop + 1.6, P, 3), { tone: "lo" }),
        ) +
        `</g>`,
    );
    o.push(
      `<clipPath id="oversell-receipt-${id}"><path d="${sweep}"/></clipPath><g clip-path="url(#oversell-receipt-${id})">` +
        part(`receipt-${id}`, fills(receiptPaths), { className: "fig-lamp" }) +
        part(`receipt-${id}-ink`, inks(receiptPaths, "hi", "faint") + L(print, { tone: "lo", free: true })) +
        `</g>`,
    );
    return o.join("");
  }

  out.push(reader(READERS[0]));

  // ---- tower -----------------------------------------------------------------------------------
  out.push(`<path class="iso-halo" d="${k.haloOf(PLINTH, 0, 6, P)}"/>`);
  // plinth with kick slots and the cable gland for Bob's reader
  out.push(S(k.slabOf(PLINTH, 0, PLINTH_H, P, 4, 0.6), { tone: "lo" }));
  out.push(onFront(PLINTH.y + PLINTH.d, path(Array.from({ length: 7 }, (_, i) => rect(-18.8 + i * 6, 2.8, -17.2 + i * 6, 7.2, 0.8, 3)).join(""), "faint")));
  out.push(S(k.slabOf({ x: 33, y: 4.4, w: 1.8, d: 7.2, r: 1 }, 1, 6.4, P, 3, 0.3), { tone: "mid" }));
  // body: door seam on the front, vents and a data plate on the side
  out.push(S(k.slabOf(BODY, PLINTH_H, TOP - PLINTH_H, P, 4, 1), { tone: "mid" }));
  out.push(onFront(FRONT, path(rect(-28.2, 13, 28.2, 148, 2), "faint")));
  for (const z of [30, 128]) out.push(S(k.cylinder(BODY.x + 0.4, FRONT + 0.4, 1.3, z, 9, P, 16), { tone: "mid", inner: L(k.sideArc(BODY.x + 0.4, FRONT + 0.4, 1.3, z + 4.5, P, 8), { tone: "faint" }) }));
  out.push(onSide(BODY.x + BODY.w, path(Array.from({ length: 6 }, (_, i) => rect(15 - i * 4, 126, 13.4 - i * 4, 144, 0.8, 3)).join(""), "faint")));
  const DATA: k.Plan = { x: 30, y: -14, w: 0.8, d: 22, r: 0.6 };
  out.push(S(k.slabOf(DATA, 34, 12, P, 3), { tone: "lo", crease: "none" }));
  out.push(onSide(30.8, path([16, 10, 13].map((len, i) => `M-5 ${-(43 - i * 3)}h${len}`).join(""), "lo", ' data-free=""')));
  out.push(D([at([30.8, -12.2, 40]), at([30.8, 6.2, 40])], { size: 0.45, tone: "mid" }));
  // lock plate with keyhole, right of the window
  out.push(S(k.slabOf({ x: 24.8, y: FRONT, w: 2.4, d: 1, r: 0.5 }, 66, 10, P, 2, 0.3), { tone: "mid" }));
  out.push(D([at([26, FRONT + 1, 72.6])], { size: 0.55, tone: "hi" }));
  out.push(L(k.segment([26, FRONT + 1, 72.6], [26, FRONT + 1, 70.4], P), { tone: "hi", free: "end" }));

  // window recess: back wall with chute rails, the gate under the item, the item, the gate housing
  const rails = [-15.4, 7].map((x) => S(k.slabOf({ x, y: BACK, w: 2.4, d: 2.6, r: 0.4 }, WIN.z0, WIN.z1 - WIN.z0, P, 2), { tone: "lo" })).join("");
  const gate = part("gate", S(k.slabOf(GATE, SHELF - 2, 2, P, 2, 0.3), { tone: "mid" }));
  const itemPaths = k.slabOf(ITEM, SHELF, ITEM_H, P, 3, 0.6);
  const itemFront = ITEM.y + ITEM.d;
  const label = k.pathOf(k.roundedPlan({ x: ITEM.x + 2.6, y: SHELF + 5, w: 10.8, d: 9.4, r: 1 }, 3).map(([x, z]) => at([x, itemFront, z])), true);
  const labelRules = [2.6, 5.2].map((dz, i) => k.segment([ITEM.x + 4.4, itemFront, SHELF + 8 + dz], [ITEM.x + 11.6 - i * 2.4, itemFront, SHELF + 8 + dz], P)).join("");
  const item = part(
    "item",
    S(itemPaths, { tone: "hi", lit: true, crease: "lo", inner: L(k.sideSeam(ITEM, SHELF + ITEM_H - 4, P, 3), { tone: "lo" }) }) + L(label, { tone: "lo" }) + L(labelRules, { tone: "lo", free: true }),
  );
  const housing = S(k.slabOf(HOUSING, SHELF, 3, P, 2, 0.3), { tone: "mid" });
  out.push(recess("oversell-window", WIN, FRONT, { back: 1, inside: rails + gate + item + housing }));

  // front frame: tray lip, stiles, mullion, top rail; glare on the glass; frame screws
  const bar = (plan: k.Plan, z0: number, z1: number, tone: k.Tone = "mid"): string => S(k.slabOf(plan, z0, z1 - z0, P, 2, 0.4), { tone });
  out.push(bar({ x: -24, y: FRONT, w: 48, d: 4.6, r: 0.6 }, 18, 26));
  out.push(bar({ x: -24, y: FRONT, w: 3, d: BAR, r: 0.4 }, 26, 118));
  out.push(bar({ x: -21, y: FRONT, w: 42, d: BAR, r: 0.2 }, MULLION[0], MULLION[1]));
  out.push(bar({ x: 21, y: FRONT, w: 3, d: BAR, r: 0.4 }, 26, 118));
  out.push(bar({ x: -24, y: FRONT, w: 48, d: BAR, r: 0.4 }, 118, 121));
  out.push(onFront(FRONT, path(`M-21 ${-92}L4 ${-MULLION[1]}M-21 ${-82}L-5 ${-MULLION[1]}`, "faint")));
  out.push(D([at([-22.5, FRONT + BAR, 119.5]), at([22.5, FRONT + BAR, 119.5]), at([-21, FRONT + 4.6, 22]), at([21, FRONT + 4.6, 22])], { size: 0.45, tone: "mid" }));

  // counter: bezel, one drum behind a window, four screws, knurled reset knob
  out.push(S(k.slabOf(BEZEL, BEZEL_Z[0], BEZEL_Z[1] - BEZEL_Z[0], P, 3, 0.6), { tone: "mid" }));
  out.push(
    recess("oversell-counter", DIGITS, FRONT + BEZEL.d, {
      back: 0,
      backLines: path(`M${DIGITS.x0} ${-(DIGITS.z0 + 2.2)}H${DIGITS.x1}M${DIGITS.x0} ${-(DIGITS.z1 - 2.2)}H${DIGITS.x1}`, "faint") + textSlot("counter", "", "1", { size: 13, x: 0, y: -131.4 }).replace('<g transform="">', "<g>"),
    }),
  );
  out.push(D([[-11.6, 126.4], [11.6, 126.4], [-11.6, 144.6], [11.6, 144.6]].map(([x, z]) => at([x!, FRONT + BEZEL.d, z!])), { size: 0.45, tone: "mid" }));
  out.push(S(k.cylinder(10, FRONT + 1.5, 1.3, BEZEL_Z[1], 2.4, P, 16), { tone: "mid", inner: L(k.knurl(10, FRONT + 1.5, 1.3, BEZEL_Z[1], BEZEL_Z[1] + 2.4, 16, P, 0.3), { tone: "lo" }) }));

  // cornice with corner screws, crown with vent slots, lamp (lens turns red at the violation)
  out.push(S(k.slabOf(CORNICE, TOP, CROWN_Z - TOP, P, 4, 1), { tone: "mid" }));
  const screws = k.corners(CORNICE, 4.5);
  out.push(L(screws.map(([x, y]) => k.ring(x, y, 1.8, CROWN_Z, P, 14)).join(""), { tone: "lo" }));
  out.push(D(screws.map(([x, y]) => at([x, y, CROWN_Z])), { size: 0.45, tone: "mid" }));
  out.push(S(k.slabOf(CROWN, CROWN_Z, CROWN_TOP - CROWN_Z, P, 4, 0.6), { tone: "mid" }));
  out.push(L(Array.from({ length: 5 }, (_, i) => k.planOutline({ x: -14 + i * 6.4, y: -14, w: 2.4, d: 9, r: 1.2 }, CROWN_TOP, P, 3)).join(""), { tone: "faint" }));
  out.push(S(k.cylinder(LAMP[0], LAMP[1], 6.5, CROWN_TOP, 3, P, 20, 0.4), { tone: "lo" }));
  const lens = k.cylinder(LAMP[0], LAMP[1], 4.8, CROWN_TOP + 3, 9, P, 20);
  out.push(part("lamp", fills(lens), { className: "fig-lamp" }));
  out.push(inks(lens, "hi", "lo", L(k.sideArc(LAMP[0], LAMP[1], 4.8, CROWN_TOP + 7.5, P, 12), { tone: "faint" })));
  out.push(S(k.cylinder(LAMP[0], LAMP[1], 5.6, CROWN_TOP + 12, 2.4, P, 20, 0.4), { tone: "mid" }));

  out.push(reader(READERS[1]));

  const svg = k.figureSvg({ width: W, height: H, label: WORDS.drawing, body: out.join("") });
  return artOf(svg, P);
}

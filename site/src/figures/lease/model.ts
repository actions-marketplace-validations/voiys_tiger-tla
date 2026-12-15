/**
 * lease: a frozen lease holder ("server 1") saves after its lease ("ticket") expired. The page assigns
 * the figure's number (Fig 2 on the home page, under "A harder one").
 *
 * The object is a LEASE BENCH: a lock server (a take-a-number ticket dispenser) at the back, its
 * lease timer in the middle, two identical node consoles left and right, a straight track from each
 * node to the log printer that stands for storage at the front, its paper strip rising out of its top.
 * Every pose below is a pure function of one checker state (`read` -> `poseOf`), so the
 * canned traces and a live checker result drive the bench the same way.
 *
 * PARTS (84 solids: 70 in "Accept all writes", the gate's 14 only with the fixed spec; lines, dots and
 *        recesses are details on those solids; moving or switched parts in CAPITALS)
 *   base (11)        plate with bevel and halo · 4 feet (flange + foot) · inset groove · 4 corner screws with
 *                    rings · ruler strip with ticks · label plate with 3 rule lines and 2 screws
 *   lock server (8)  deck with screws · tower body with 2 seams, side vents, a door panel and its screws ·
 *                    token window (recess, digits) · visor hood · ticket mouth (recess) with the next ticket's
 *                    tongue and its perforation · holder register slot (recess) with 3 detents · HOLDER SLIDER
 *                    with its index line · cap with screws · ticket spool with 2 seams · spool hub with knurl
 *   nodes (2 x 7)    plinth · console body with a sloped panel (prism), its inset panel and grille slots ·
 *                    launch port (recess) · key switch (prism along y) with its slot · side vents ·
 *                    ticket clip back plate · TICKET (rises, digits) · clip front plate with rivets ·
 *                    lamp lens in a flush bezel ring · LAMP GLOW (on while the node thinks it holds a lease)
 *   tracks (2 x 4)   2 trestles · bed with its centre groove and rivets · cradle buffer block
 *   timer (12)       base · 2 end blocks with screws · stop rail · cursor rail · ruler strip with ticks 0 to 4 ·
 *                    STOP PIN (carrier, pin, cap) · CURSOR (carriage, index pointer with its line, knurled knob)
 *   printer (13)     inlet deck with a seam, vents, screws and 2 dock slots · 2 reader heads with their slots
 *                    and rivets · 2 transfer bars into the body · body with a seam, vents and screws · storage
 *                    ALARM lens (red only at the violation) in a bezel ring with a Fresnel ring · "highest
 *                    token" WINDOW (recess, digits; fixed spec only) · paper roll (prism along x) with its core
 *                    · 2 roll cheeks · paper guide · slot · PAPER STRIP (rises, 2 printed ROWS) · tear bar
 *                    with its serration
 *   gate (2 x 7, fixed spec only)  left post · SHUTTER blade with its stiffener · right post · head with
 *                    screws · reject pocket floor · pocket far walls · pocket near wall (fig-hide parts)
 *   subject (2 x 2)  CARTRIDGE node 1 (the one lit part: body, handle, label recess, token window with
 *                    digits) · CARTRIDGE node 2 (same, hi)
 *
 * MAPPING (state variable -> part -> what it does)
 *   token           lock server token window      digits: the last token issued (0 at Init)
 *   holder          holder register slider        slides left (n1), centre (none), right (n2)
 *   expires         timer stop pin                x = expires * CLOCK_STEP (moves on every Acquire)
 *   clock           timer cursor                  x = clock * CLOCK_STEP (moves on every Tick);
 *                                                 the lease has run out once the cursor reaches the pin
 *   mine[n]         node n's ticket               rises out of its clip once mine[n] > 0, digits = mine[n];
 *                                                 the same digit is printed on cartridge n's nose
 *   pc[n]           node n's lamp glow            on for leased and writing
 *                   cartridge n                   idle, leased: cradle · writing: middle of the track ·
 *                                                 done: docked on the printer's inlet deck ·
 *                                                 rejected: stopped short of the shutter, slid into the pocket
 *                   node n's shutter              drops in front of the inlet when pc[n] = rejected
 *   storage         paper strip                   rises one NOTCH out of the printer's top per applied write;
 *                                                 row j prints storage[j]; top to bottom it reads 2 then 1 after step 7
 *                   row j digit                   red only at the violation, on a token lower than the one before it
 *   maxSeen         highest-token window          digits (fixed spec only)
 *   (has maxSeen)   gate: shutters, heads, posts, reject pockets, window: fig-hide, present only for the fixed spec
 *   (violation)     storage alarm lamp            red only on the counterexample's violating state
 *
 * Per step, buggy (fixed differs only where noted):
 *   0 Init            token 0 · slider centre · cursor 0, pin 0 · carts in cradles · strip at rest
 *                     (fixed: gate present, window 0)
 *   1 Acquire(n1)     token 1 · slider left · pin to 1 · ticket n1 rises "1" · lamp n1 on
 *   2 CheckLease(n1)  cartridge n1 (lit) runs to the middle of its track and stays there
 *   3 Tick            cursor to 1: it reaches the pin while cartridge n1 sits mid-track, lamp n1 still on
 *   4 Acquire(n2)     token 2 · slider right · pin to 2 · ticket n2 rises "2" · lamp n2 on
 *   5 CheckLease(n2)  cartridge n2 to the middle of its track · both lamps on
 *   6 Write(n2)       cartridge n2 docks · lamp n2 off · strip rises, prints 2 (fixed: window 2)
 *   7 Write(n1)       cartridge n1 docks · lamp n1 off · strip rises, reads 2 then 1 · the 1 and the alarm red
 *                     (fixed: shutter n1 drops, cartridge n1 goes to its pocket, strip still reads 2, nothing red)
 */
import { asArray, asInt, asOneOf, asRecord, parseVars, type TlaValue } from "../runtime/tla.ts";
import { isViolation, modelFromTrace } from "../runtime/trace.ts";
import type { CardMeta, FigureContext, FigureDef, FigureModels, Point3, Pose, StepperModel } from "../runtime/types.ts";
import {
  CLOCK_MAX,
  CLOCK_STEP,
  DIGIT_MAX,
  DOCK_DY,
  HOLDER_SHIFT,
  MID_DY,
  NODES,
  NOTCH,
  POCKET_DX,
  POCKET_SIDE,
  ROWS,
  SHUTTER_DROP,
  STOP_DY,
  TICKET_RISE,
  type NodeId,
} from "./layout.ts";
import { TRACES } from "./trace.gen.ts";

// ---------------------------------------------------------------------------
// Words: every string a reader can see or hear, from COPY.md v5 "Fig 2 plate: `lease`", verbatim.
// ---------------------------------------------------------------------------

const BUGGY = TRACES.buggy;
const STEPS = BUGGY.states.length - 1;

type Step = { readonly action: string | null; readonly sentence: string };

export const WORDS = {
  title: "TWO SERVERS, ONE TICKET AT A TIME",
  /** Keyboard hint (hidden from screen readers in the site's chrome). */
  hint: "ARROW KEYS STEP · SPACE PLAYS",
  /** Hint for touch screens (`(pointer: coarse)`). */
  hintTouch: "TAP PLAY TO WATCH IT HAPPEN",
  variants: { default: "Save every change", fixed: "Reject older tickets" },
  /** Position text, the only counter on the plate: "Start", then "Step {n} of {7}". */
  position: (step: number, total: number) => (step === 0 ? "Start" : `Step ${step} of ${total}`),
  caption: `Server 1 checks its ticket and then freezes. The ticket runs out, server 2 gets a new one and saves, and server 1's old save lands on top. ttla found these ${STEPS} steps. No shorter order breaks the rule.`,
  captionFixed: `Now storage remembers the highest ticket number it has saved and turns away anything older. The same ${STEPS} steps end with server 1's save rejected.`,
  keys: ["lit cartridge · server 1's save, still on its way", "red digit · an older ticket saved after a newer one"],
  keysFixed: ["lit cartridge · server 1's save, still on its way", "closed shutter · a save that storage turned away"],
  /** Under the plate (small). */
  under: "Open Lease.tla in the playground. If you know this bug by name: it is a lock with a timeout, and the fix is a fencing token.",
  /** aria-label of the drawing (the <svg>). */
  drawing: `A bench with a ticket dispenser that hands out numbered turns, a timer, two servers and a printer that lists saves in the order they were accepted. It shows the ${STEPS} steps in which a frozen server's old save is accepted after a newer one.`,
  /** aria-label of the stepper stage. */
  stage: `Late save example, ${STEPS} steps. Arrow keys step, Home and End jump to the ends, Space plays.`,
  /** Readout: `{action}`, and on the violating step `{action} · NoStaleWrite broken`. */
  readout: (action: string, broken: string | null) => (broken ? `${action} · ${broken} broken` : action),
  initAction: "Init",
  /** Step sentences of the canned traces, exactly as COPY.md has them, keyed by the action they follow. */
  buggy: [
    { action: null, sentence: "Neither server has a ticket yet, and nothing has been saved." },
    { action: "Acquire(n1)", sentence: "Server 1 gets ticket 1, good until the clock hits 1." },
    { action: "CheckLease(n1)", sentence: "Server 1 checks its ticket, sees the clock is still at 0 and starts saving." },
    { action: "Tick", sentence: "While server 1 is frozen, the clock hits 1 and its ticket expires without it noticing." },
    { action: "Acquire(n2)", sentence: "Ticket 1 has expired, so the dispenser gives server 2 ticket 2." },
    { action: "CheckLease(n2)", sentence: "Server 2 checks that its ticket is still good and starts saving." },
    { action: "Write(n2)", sentence: "Server 2's changes arrive first and are saved with ticket 2." },
    { action: "Write(n1)", sentence: "Server 1's changes arrive late and are saved after server 2's, so the tickets read 2, then 1." },
  ] satisfies ReadonlyArray<Step>,
  /** "Reject older tickets": steps 1 to 5 are the sentences above. */
  fixed: {
    0: { action: null, sentence: "No one has a ticket, nothing is saved and the highest ticket number saved so far is 0." },
    6: { action: "Write(n2)", sentence: "Server 2's changes are saved, and storage remembers 2 as the highest ticket number so far." },
    7: { action: "Write(n1)", sentence: "Server 1's changes arrive late and are rejected, because ticket 1 is older than ticket 2." },
  } satisfies Readonly<Record<number, Step>>,
  /** Sentences for states outside the canned traces (a live checker run). Not in COPY.md: listed in the report. */
  live: {
    acquire: (node: string, token: number, until: number) => `Server ${node} gets ticket ${token}, good until the clock hits ${until}.`,
    check: (node: string) => `Server ${node} checks that its ticket is still good and starts saving.`,
    tick: (clock: number, expiredToken: number | null) => `The clock hits ${clock}${expiredToken === null ? "" : ` and ticket ${expiredToken} expires`}.`,
    applied: (node: string, token: number) => `Server ${node}'s changes arrive and are saved with ticket ${token}.`,
    broken: (node: string, held: string) => `Server ${node}'s changes arrive late and are saved after a newer ticket, so the tickets read ${held}.`,
    refused: (node: string, token: number, highest: number) => `Server ${node}'s changes arrive late and are rejected, because ticket ${token} is older than ticket ${highest}.`,
    other: (action: string, clock: number, held: string) => `After ${action}, the clock is at ${clock} and the saved tickets read ${held}.`,
    held: (tokens: ReadonlyArray<number>) => (tokens.length === 0 ? "nothing" : tokens.join(", then ")),
  },
} as const;

// ---------------------------------------------------------------------------
// Reading one checker state
// ---------------------------------------------------------------------------

const PCS = ["idle", "leased", "writing", "done", "rejected"] as const;
type Pc = (typeof PCS)[number];
const HOLDERS = ["none", ...NODES] as const;
type Holder = (typeof HOLDERS)[number];
const VARS = ["clock", "holder", "expires", "token", "mine", "pc", "storage"] as const;

export interface View {
  readonly clock: number;
  readonly expires: number;
  readonly token: number;
  readonly holder: Holder;
  readonly mine: Readonly<Record<NodeId, number>>;
  readonly pc: Readonly<Record<NodeId, Pc>>;
  readonly storage: ReadonlyArray<number>;
  /** Highest token storage has applied: present only in the fixed spec, where the gate exists. */
  readonly maxSeen: number | null;
}

const inRange = (value: number, low: number, high: number, what: string): number => {
  if (value < low || value > high) throw new Error(`${what}: ${value} is outside ${low}..${high}, which the bench cannot show`);
  return value;
};

/** A function over exactly the nodes n1 and n2, each value parsed by `each`. */
function perNode<T>(value: TlaValue | undefined, what: string, each: (v: TlaValue | undefined, name: string) => T): Record<NodeId, T> {
  const record = asRecord(value, what);
  const keys = Object.keys(record).sort();
  if (keys.join() !== [...NODES].sort().join()) throw new Error(`${what}: expected exactly the nodes ${NODES.join(", ")}, got ${keys.join(", ") || "none"}`);
  return { n1: each(record.n1, `${what}[n1]`), n2: each(record.n2, `${what}[n2]`) };
}

export function readLease(vars: Readonly<Record<string, string>>): View {
  for (const name of Object.keys(vars)) if (!(VARS as ReadonlyArray<string>).includes(name) && name !== "maxSeen") throw new Error(`unexpected variable ${name}`);
  for (const name of VARS) if (!(name in vars)) throw new Error(`missing variable ${name}`);
  const v = parseVars(vars);
  const digit = (value: TlaValue | undefined, what: string) => inRange(asInt(value, what), 0, DIGIT_MAX, what);
  const view: View = {
    clock: inRange(asInt(v.clock, "clock"), 0, CLOCK_MAX, "clock"),
    expires: inRange(asInt(v.expires, "expires"), 0, CLOCK_MAX, "expires"),
    token: digit(v.token, "token"),
    holder: asOneOf(v.holder, HOLDERS, "holder"),
    mine: perNode(v.mine, "mine", digit),
    pc: perNode(v.pc, "pc", (value, what) => asOneOf(value, PCS, what)),
    storage: asArray(v.storage, "storage").map((value, index) => digit(value, `storage[${index + 1}]`)),
    maxSeen: "maxSeen" in v ? digit(v.maxSeen, "maxSeen") : null,
  };
  if (view.storage.length > ROWS) throw new Error(`storage: ${view.storage.length} writes, but the paper strip has ${ROWS} rows`);
  for (const node of NODES) {
    if (view.pc[node] === "rejected" && view.maxSeen === null) throw new Error(`pc[${node}] is "rejected" in a spec without maxSeen: there is no gate to refuse it`);
  }
  return view;
}

// ---------------------------------------------------------------------------
// Pose: where every part is for one state
// ---------------------------------------------------------------------------

const ZERO: Point3 = [0, 0, 0];

/** Cartridge offset from the cradle for `pc[n]`. */
export function cartOffset(pc: Pc, node: NodeId): Point3 {
  switch (pc) {
    case "idle":
    case "leased":
      return ZERO;
    case "writing":
      return [0, MID_DY, 0];
    case "done":
      return [0, DOCK_DY, 0];
    case "rejected":
      return [POCKET_SIDE[node] * POCKET_DX, STOP_DY, 0];
  }
}

const HOLDER_X: Readonly<Record<Holder, number>> = { none: 0, n1: -HOLDER_SHIFT, n2: HOLDER_SHIFT };
const believesLease = (pc: Pc): boolean => pc === "leased" || pc === "writing";
const digits = (value: number | undefined): string => (value === undefined || value === 0 ? "" : String(value));

/** Gate parts that exist only when the state carries `maxSeen` (the fixed spec). */
export const GATE_PARTS = ["window", ...NODES.flatMap((node) => [`gate-${node}-back`, `gate-${node}-front`, `shutter-${node}`, `pocket-${node}-back`, `pocket-${node}-front`])];

export function poseOfLease(view: View, ctx: FigureContext): Pose {
  const violated = isViolation(ctx);
  const gate = view.maxSeen !== null;
  const move: Record<string, Point3> = {
    cursor: [view.clock * CLOCK_STEP, 0, 0],
    stop: [view.expires * CLOCK_STEP, 0, 0],
    holder: [HOLDER_X[view.holder], 0, 0],
    strip: [0, 0, view.storage.length * NOTCH],
  };
  const on: Record<string, boolean> = { alarm: violated };
  const text: Record<string, string> = {
    "token-digit": String(view.token),
    "max-seen-digit": view.maxSeen === null ? "" : String(view.maxSeen),
  };
  for (const node of NODES) {
    move[`cart-${node}`] = cartOffset(view.pc[node], node);
    move[`ticket-${node}`] = [0, 0, view.mine[node] > 0 ? TICKET_RISE : 0];
    move[`shutter-${node}`] = [0, 0, view.pc[node] === "rejected" ? -SHUTTER_DROP : 0];
    on[`lamp-${node}`] = believesLease(view.pc[node]);
    text[`ticket-${node}-digit`] = digits(view.mine[node]);
    text[`cart-${node}-digit`] = digits(view.mine[node]);
  }
  for (const id of GATE_PARTS) on[id] = gate;
  for (let row = 1; row <= ROWS; row++) {
    const token = view.storage[row - 1];
    const before = view.storage[row - 2];
    text[`row-${row}-digit`] = token === undefined ? "" : String(token);
    on[`row-${row}`] = violated && token !== undefined && before !== undefined && token < before;
  }
  return { move, on, text };
}

// ---------------------------------------------------------------------------
// Words for one state
// ---------------------------------------------------------------------------

const nodeName = (node: string): string => node.replace(/^n/, "");
const ACTION = /^(Acquire|CheckLease|Write)\((n\d+)\)$/;

function liveSentence(view: View, ctx: FigureContext): string {
  const action = ctx.state.action;
  const w = WORDS.live;
  if (action === null) return (view.maxSeen === null ? WORDS.buggy[0]! : WORDS.fixed[0]).sentence;
  if (action === "Tick") return w.tick(view.clock, view.holder !== "none" && view.clock === view.expires ? view.token : null);
  const match = action.match(ACTION);
  const node = match?.[2] as NodeId | undefined;
  if (!match || !node || !(NODES as ReadonlyArray<string>).includes(node)) return w.other(action, view.clock, w.held(view.storage));
  const name = nodeName(node);
  if (match[1] === "Acquire") return w.acquire(name, view.token, view.expires);
  if (match[1] === "CheckLease") return w.check(name);
  if (view.pc[node] === "rejected") return w.refused(name, view.mine[node], view.maxSeen ?? 0);
  if (isViolation(ctx)) return w.broken(name, w.held(view.storage));
  return w.applied(name, view.mine[node]);
}

/** The canned traces speak COPY.md word for word; anything else (a live run) gets the templates. */
function spokenOf(view: View, ctx: FigureContext): string {
  const step = ctx.state.step;
  const canned: Step | undefined =
    ctx.trace.id === "lease.buggy" ? WORDS.buggy[step] : ctx.trace.id === "lease.fixed-witness" ? ((WORDS.fixed as Readonly<Record<number, Step>>)[step] ?? (step >= 1 && step <= 5 ? WORDS.buggy[step] : undefined)) : undefined;
  if (ctx.trace.id === "lease.buggy" || ctx.trace.id === "lease.fixed-witness") {
    if (!canned) throw new Error(`${ctx.trace.id}: no step sentence for step ${step}`);
    if (canned.action !== ctx.state.action) throw new Error(`${ctx.trace.id} step ${step}: the sentence is written for ${canned.action ?? "Init"}, the trace has ${ctx.state.action ?? "Init"} (regenerated trace? update WORDS)`);
    return canned.sentence;
  }
  return liveSentence(view, ctx);
}

// ---------------------------------------------------------------------------
// In-flight paths between two poses
// ---------------------------------------------------------------------------

const clamp01 = (x: number): number => Math.max(0, Math.min(1, x));
const smooth = (x: number): number => x * x * (3 - 2 * x);
/** `t` remapped onto [from, to] of the transition, eased at both ends. */
const during = (t: number, from: number, to: number): number => smooth(clamp01((t - from) / (to - from)));
const lerp3 = (a: Point3, b: Point3, s: number): Point3 => [a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s, a[2] + (b[2] - a[2]) * s];
const same = (a: Point3, b: Point3): boolean => Math.abs(a[0] - b[0]) < 1e-6 && Math.abs(a[1] - b[1]) < 1e-6 && Math.abs(a[2] - b[2]) < 1e-6;

/** A point `s` of the way along a polyline, by length. */
function along(points: ReadonlyArray<Point3>, s: number): Point3 {
  const lengths = points.slice(1).map((point, index) => Math.hypot(point[0] - points[index]![0], point[1] - points[index]![1], point[2] - points[index]![2]));
  const total = lengths.reduce((sum, length) => sum + length, 0);
  if (total < 1e-9) return points[points.length - 1]!;
  let left = s * total;
  for (let index = 0; index < lengths.length; index++) {
    const length = lengths[index]!;
    if (left <= length || index === lengths.length - 1) return lerp3(points[index]!, points[index + 1]!, length < 1e-9 ? 1 : clamp01(left / length));
    left -= length;
  }
  return points[points.length - 1]!;
}

/**
 * A cartridge never cuts a corner: it runs along its track, and it enters or leaves its reject pocket
 * sideways from the stop position (the pocket sits beside the track, at bed height).
 */
function cartPath(a: Point3, b: Point3): ReadonlyArray<Point3> {
  const offTrack = (p: Point3): boolean => Math.abs(p[0]) > 1e-6;
  if (offTrack(a) === offTrack(b)) return [a, b];
  return [a, [0, STOP_DY, 0], b];
}

export function betweenLease(from: Pose, to: Pose, t: number): Pose["move"] {
  const out: Record<string, Point3> = {};
  for (const key of new Set([...Object.keys(from.move), ...Object.keys(to.move)])) {
    const a = from.move[key] ?? ZERO;
    const b = to.move[key] ?? ZERO;
    if (same(a, b)) out[key] = b;
    else if (key.startsWith("cart-")) {
      // Into the pocket: wait for the shutter to close first. Out of it: leave before the shutter opens.
      const intoPocket = Math.abs(b[0]) > 1e-6;
      out[key] = along(cartPath(a, b), intoPocket ? during(t, 0.2, 1) : during(t, 0, 0.85));
    } else if (key.startsWith("shutter-")) out[key] = lerp3(a, b, b[2] < a[2] ? during(t, 0, 0.45) : during(t, 0.6, 1));
    else if (key === "strip") out[key] = lerp3(a, b, b[2] > a[2] ? during(t, 0.6, 1) : during(t, 0, 0.45));
    else out[key] = lerp3(a, b, t);
  }
  return out;
}

// ---------------------------------------------------------------------------
// The figure
// ---------------------------------------------------------------------------

export const FIGURE: FigureDef<View> = {
  id: "lease",
  read: readLease,
  poseOf: poseOfLease,
  infoOf: (view, ctx) => {
    const violated = isViolation(ctx);
    return {
      readout: WORDS.readout(ctx.state.action ?? WORDS.initAction, violated ? ctx.trace.violated : null),
      spoken: spokenOf(view, ctx),
      violated,
      position: WORDS.position(ctx.state.step, ctx.trace.states.length - 1),
    };
  },
  between: betweenLease,
};

export const CARD: CardMeta = {
  title: WORDS.title,
  hint: WORDS.hint,
  hintTouch: WORDS.hintTouch,
  caption: WORDS.caption,
  keys: WORDS.keys,
  label: WORDS.drawing,
  stageLabel: WORDS.stage,
  variants: {
    default: { label: WORDS.variants.default, caption: WORDS.caption, keys: WORDS.keys },
    fixed: { label: WORDS.variants.fixed, caption: WORDS.captionFixed, keys: WORDS.keysFixed },
  },
};

export const MODELS: FigureModels = {
  default: modelFromTrace(FIGURE, TRACES.buggy),
  fixed: modelFromTrace(FIGURE, TRACES["fixed-witness"]),
} satisfies { default: StepperModel; fixed: StepperModel };

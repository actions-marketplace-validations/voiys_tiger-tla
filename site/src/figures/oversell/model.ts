/**
 * oversell (Fig 1 on the home page): two checkouts sell the last item.
 *
 * Object: a vending tower that holds one item behind a glass front, with a mechanical stock counter,
 * a sliding gate under the item and a delivery tray at the bottom, flanked by two card readers on
 * posts (Alice's on the left, Bob's on the right). Each reader shows the stock value its checkout
 * read and prints a receipt out of its top when a card is charged; a "sold out" shutter can close
 * over its receipt slot.
 *
 * MAPPING (state variable -> part -> motion, lamp or digits). Pure function of one checker state.
 *
 *   stock               tower counter `counter`          digits: stock (1, then 0)
 *   charged # {}        `item` (lit) + `gate`            gate slides right into its housing (x + GATE_TRAVEL),
 *                                                        then the item falls DROP straight down to the tray
 *   b \in charged       `receipt-b` + `receipt-b-ink`    receipt rises RISE out of the reader's top slot
 *   seen[b]             reader display `display-b`       digits: "" while browsing, then seen[b] (stays 1)
 *   step[b]="sold out"  `shutter-b`                      shutter slides out of the printer housing over the
 *                                                        receipt slot (y + SHUT)
 *   violated state      `lamp` + receipt of the buyer    red (fills only; the ink outline stays ink)
 *                       named by the violating action
 *
 *   step      buggy (Use the earlier count)                  fixed witness (Check and take in one step)
 *   0 Init    counter 1 · displays blank · item on gate      same
 *   1 RS(a)   alice display 1                                same
 *   2 RS(b)   bob display 1                                  same
 *   3 CO(a)   counter 0 · gate opens, item drops to tray ·   same
 *             alice receipt up
 *   4         CO(b): bob receipt up (red), lamp red,         SO(b): bob shutter closes, bob display
 *             counter still 0, bob display still 1           still 1, no receipt, no red
 *
 * PARTS (59 solids), drawn in build.ts:
 *   base (11)       bench plate on 4 feet (flange + foot each), inset groove, 4 corner screws with
 *                   rings, ruler strip with ticks, label plate with rule lines and 2 screws
 *   structure (14)  tower plinth with kick slots, tower body with door seam, cornice with corner
 *                   screws, crown with vent slots; front frame: tray lip, 2 stiles, mullion, top
 *                   rail; data plate (rule lines, 2 screws) and lock plate (keyhole) on the case;
 *                   cable gland on the plinth side; side vents (slots)
 *   mechanism (10)  window recess (back wall, left wall, floor), 2 chute rails, gate, gate
 *                   housing, 2 flat cables from the reader bases into the tower
 *   controls (21)   counter bezel with digit window, 4 screws and a knurled reset knob; lamp base,
 *                   lens and cap; per reader: base flange (bolts), lower collar, post, upper
 *                   collar, yoke, head (display window, keypad, card-swipe bezel, receipt slot),
 *                   2 shutter rails, shutter with grip
 *   subject (3+)    the item (lit carton, lid seam, label), 2 receipts (printed lines)
 */
import { asArray, asInt, asOneOf, asRecord, parseVars, type TlaValue } from "../runtime/tla.ts";
import { isViolation, modelFromTrace } from "../runtime/trace.ts";
import type { CardMeta, FigureContext, FigureDef, FigureModels, Point3, Pose, StepInfo } from "../runtime/types.ts";
import { TRACES } from "./trace.gen.ts";

export const BUYERS = ["alice", "bob"] as const;
export type Buyer = (typeof BUYERS)[number];
export const STEPS = ["browsing", "read", "paid", "sold out"] as const;
export type Step = (typeof STEPS)[number];

/** Travel of the moving parts, in world units (shared with build.ts). */
export const DROP = 56;
export const GATE_TRAVEL = 20;
export const RISE = 22;
export const SHUT = 8.2;

// ---------------------------------------------------------------------------
// Words: every user-visible string of this figure (COPY.md v5, "Fig 1 plate: `oversell`"). The figure
// label ("Fig 1") belongs to the page that shows the figure, so it is not here.
// ---------------------------------------------------------------------------

const STEP_COUNT = TRACES.buggy.states.length - 1;
const REFUSED = TRACES["fixed-witness"].states[TRACES["fixed-witness"].states.length - 1]!.action;
if (REFUSED !== "SoldOut(bob)") throw new Error(`oversell: the fixed caption says Bob is refused, the witness ends with ${REFUSED}`);

const NAME: Readonly<Record<Buyer, string>> = { alice: "Alice", bob: "Bob" };
const POSSESSIVE: Readonly<Record<Buyer, string>> = { alice: "her", bob: "his" };
const SUBJECT: Readonly<Record<Buyer, string>> = { alice: "she", bob: "he" };

export const WORDS = {
  title: "ONE ITEM, TWO SHOPPERS",
  hint: "ARROW KEYS STEP · SPACE PLAYS",
  hintTouch: "TAP PLAY TO WATCH IT HAPPEN",
  variants: { default: "Use the earlier count", fixed: "Check and take in one step" },
  caption: {
    default: `Both checkouts looked at the stock before either one paid, so both sold the last item. ttla tried every order and found this one in ${STEP_COUNT} steps.`,
    fixed: `Now a checkout checks the stock and takes the item in one step, so nobody can slip in between. Bob sees "Sold out" and pays nothing.`,
  },
  keys: {
    default: ["number on a reader · what that checkout last saw", "red receipt · a charge for an item that was already sold"],
    fixed: ["number on a reader · what that checkout last saw", "closed shutter · sold out, no charge"],
  },
  /** aria-label of the drawing (build.ts puts it on the <svg>). */
  drawing: `A vending tower holding one item, with a counter that shows how many are left and two card readers, one for Alice and one for Bob. It shows the ${STEP_COUNT} steps in which both readers charge a card for the same item.`,
  /** aria-label of the stepper stage. */
  stage: `Last item example, ${STEP_COUNT} steps. Arrow keys step, Home and End jump to the ends, Space plays.`,
  /** The plate's one counter: "Start", then "Step {n} of {4}". */
  position: (step: number, steps: number): string => (step === 0 ? "Start" : `Step ${step} of ${steps}`),
  /** `{action}`; on the violating step `{action} · NoOversell broken`. */
  readout: (action: string, violated: string | null): string => `${action}${violated ? ` · ${violated} broken` : ""}`,
  init: "One item is left and nobody has paid yet.",
  read: (b: Buyer): string => `${NAME[b]}'s checkout sees one item left.`,
  readToo: (b: Buyer): string => `${NAME[b]}'s checkout sees one left too, because ${NAME[other(b)]}'s order hasn't gone through yet.`,
  /** Not in COPY.md: a checkout that reads 0 (the buggy spec, after the other one bought). Reachable, never on the recorded run. */
  readNone: (b: Buyer): string => `${NAME[b]}'s checkout sees nothing left.`,
  sell: (b: Buyer): string => `${NAME[b]}'s checkout marks the last item sold and charges ${POSSESSIVE[b]} card.`,
  sellAgain: (b: Buyer): string => `${NAME[b]}'s checkout trusts the old count and sells the item again, so both shoppers pay for it.`,
  take: (b: Buyer): string => `${NAME[b]}'s checkout checks and takes the last item in one step, then charges ${POSSESSIVE[b]} card.`,
  refused: (b: Buyer): string => `${NAME[b]}'s checkout finds nothing left, so ${SUBJECT[b]} sees "Sold out" and pays nothing.`,
  /** Off the recorded run: SoldOut on the buggy spec (a checkout that saw 0). */
  refusedStale: (b: Buyer): string => `${NAME[b]}'s checkout saw nothing left, so it shows "Sold out" and charges nothing.`,
} as const;

// ---------------------------------------------------------------------------
// The figure: a pure function of one checker state.
// ---------------------------------------------------------------------------

export interface View {
  readonly stock: number;
  readonly step: Readonly<Record<Buyer, Step>>;
  readonly seen: Readonly<Record<Buyer, number>>;
  readonly charged: ReadonlyArray<Buyer>;
}

const VARS = ["stock", "step", "seen", "charged"] as const;

function byBuyer<T>(value: { readonly [key: string]: TlaValue }, what: string, each: (raw: TlaValue | undefined, what: string) => T): Record<Buyer, T> {
  const keys = Object.keys(value).sort();
  if (keys.join() !== [...BUYERS].sort().join()) throw new Error(`${what}: expected exactly the buyers ${BUYERS.join(", ")}, got ${keys.join(", ") || "none"}`);
  return { alice: each(value.alice, `${what}[alice]`), bob: each(value.bob, `${what}[bob]`) };
}

const other = (b: Buyer): Buyer => (b === "alice" ? "bob" : "alice");

/** `Checkout(bob)` -> ["Checkout", "bob"]. Throws on anything this figure does not know. */
function actionOf(label: string): { readonly name: "ReadStock" | "Checkout" | "SoldOut"; readonly buyer: Buyer } {
  const match = label.match(/^(ReadStock|Checkout|SoldOut)\((\w+)\)$/);
  if (!match) throw new Error(`oversell: unknown action ${JSON.stringify(label)}`);
  return { name: match[1] as "ReadStock" | "Checkout" | "SoldOut", buyer: asOneOf(match[2], BUYERS, `action ${label}`) };
}

/** Which spec the trace comes from (the wording of Checkout and SoldOut differs): `oversell.<kind>`. */
function specOf(ctx: FigureContext): "buggy" | "fixed" {
  const kind = ctx.trace.id.slice(ctx.trace.id.lastIndexOf(".") + 1);
  if (kind.startsWith("buggy")) return "buggy";
  if (kind.startsWith("fixed")) return "fixed";
  throw new Error(`oversell: trace id ${JSON.stringify(ctx.trace.id)} is neither oversell.buggy* nor oversell.fixed*`);
}

const ZERO: Point3 = [0, 0, 0];

export const FIGURE: FigureDef<View> = {
  id: "oversell",
  read: (vars) => {
    const names = Object.keys(vars).sort();
    if (names.join() !== [...VARS].sort().join()) throw new Error(`oversell: expected the variables ${VARS.join(", ")}, got ${names.join(", ")}`);
    const v = parseVars(vars);
    const stock = asInt(v.stock, "stock");
    if (stock !== 0 && stock !== 1) throw new Error(`stock: the tower holds one item, so stock is 0 or 1, got ${stock}`);
    const step = byBuyer(asRecord(v.step, "step"), "step", (raw, what) => asOneOf(raw, STEPS, what));
    const seen = byBuyer(asRecord(v.seen, "seen"), "seen", (raw, what) => {
      const value = asInt(raw, what);
      if (value !== 0 && value !== 1) throw new Error(`${what}: a reader shows 0 or 1, got ${value}`);
      return value;
    });
    const charged = asArray(v.charged, "charged").map((raw, index) => asOneOf(raw, BUYERS, `charged[${index}]`));
    if (new Set(charged).size !== charged.length) throw new Error(`charged: duplicate buyer in ${vars.charged}`);
    for (const b of BUYERS) {
      if (charged.includes(b) !== (step[b] === "paid")) throw new Error(`oversell: ${b} is ${charged.includes(b) ? "" : "not "}charged but step is "${step[b]}"`);
      if (step[b] === "browsing" && seen[b] !== 0) throw new Error(`oversell: ${b} is browsing but has seen ${seen[b]}`);
    }
    if ((stock === 0) !== (charged.length > 0)) throw new Error(`oversell: stock ${stock} with ${charged.length} charged does not fit one item`);
    return { stock, step, seen, charged };
  },
  poseOf: (view, ctx): Pose => {
    const violated = isViolation(ctx);
    const culprit = violated ? actionOf(ctx.state.action ?? "").buyer : null;
    if (violated && actionOf(ctx.state.action ?? "").name !== "Checkout") throw new Error(`oversell: violation on ${ctx.state.action}, expected a Checkout`);
    const dropped = view.charged.length > 0;
    const move: Record<string, Point3> = {
      item: dropped ? [0, 0, -DROP] : ZERO,
      gate: dropped ? [GATE_TRAVEL, 0, 0] : ZERO,
    };
    const on: Record<string, boolean> = { lamp: violated };
    const text: Record<string, string> = { counter: String(view.stock) };
    for (const b of BUYERS) {
      const up: Point3 = view.step[b] === "paid" ? [0, 0, RISE] : ZERO;
      move[`receipt-${b}`] = up;
      move[`receipt-${b}-ink`] = up;
      move[`shutter-${b}`] = view.step[b] === "sold out" ? [0, SHUT, 0] : ZERO;
      on[`receipt-${b}`] = culprit === b;
      text[`display-${b}`] = view.step[b] === "browsing" ? "" : String(view.seen[b]);
    }
    return { move, on, text };
  },
  infoOf: (view, ctx): StepInfo => {
    const violated = isViolation(ctx);
    const steps = ctx.trace.states.length - 1;
    const label = ctx.state.action;
    const readout = WORDS.readout(label ?? "Init", violated ? ctx.trace.violated : null);
    const position = WORDS.position(ctx.state.step, steps);
    if (label === null) {
      if (view.stock !== 1 || view.charged.length > 0 || BUYERS.some((b) => view.step[b] !== "browsing")) throw new Error("oversell: the first state is not the spec's Init");
      return { readout, spoken: WORDS.init, violated, position };
    }
    const { name, buyer } = actionOf(label);
    const spec = specOf(ctx);
    let spoken: string;
    if (name === "ReadStock") {
      if (view.seen[buyer] === 0) spoken = WORDS.readNone(buyer);
      else spoken = view.step[other(buyer)] === "read" && view.charged.length === 0 ? WORDS.readToo(buyer) : WORDS.read(buyer);
    } else if (name === "Checkout") {
      if (spec === "fixed") spoken = WORDS.take(buyer);
      else spoken = violated ? WORDS.sellAgain(buyer) : WORDS.sell(buyer);
    } else {
      spoken = spec === "fixed" ? WORDS.refused(buyer) : WORDS.refusedStale(buyer);
    }
    return { readout, spoken, violated, position };
  },
  between: (from, to, eased) => {
    // The runtime hands us cubic-in-out eased time; undo it so the fall can follow gravity in real time.
    const t = eased < 0.5 ? Math.cbrt(eased / 4) : 1 - Math.cbrt(2 * (1 - eased)) / 2;
    const clamp = (value: number): number => Math.max(0, Math.min(1, value));
    const smooth = (value: number): number => value * value * (3 - 2 * value);
    const fromZ = from.move.item?.[2] ?? 0;
    const toZ = to.move.item?.[2] ?? 0;
    // Falling: the gate slides out first, then the item drops with gravity. Rising (stepping back): the reverse.
    const falling = toZ < fromZ;
    const rising = toZ > fromZ;
    const gateT = falling ? smooth(clamp(t / 0.32)) : rising ? smooth(clamp((t - 0.68) / 0.32)) : eased;
    const itemT = falling ? clamp((t - 0.36) / 0.64) ** 2 : rising ? 1 - (1 - clamp(t / 0.62)) ** 2 : eased;
    const out: Record<string, Point3> = {};
    for (const key of new Set([...Object.keys(from.move), ...Object.keys(to.move)])) {
      const a = from.move[key] ?? ZERO;
      const b = to.move[key] ?? ZERO;
      const share = key === "item" ? itemT : key === "gate" ? gateT : eased;
      out[key] = [a[0] + (b[0] - a[0]) * share, a[1] + (b[1] - a[1]) * share, a[2] + (b[2] - a[2]) * share];
    }
    return out;
  },
};

export const CARD: CardMeta = {
  title: WORDS.title,
  hint: WORDS.hint,
  hintTouch: WORDS.hintTouch,
  caption: WORDS.caption.default,
  keys: WORDS.keys.default,
  label: WORDS.drawing,
  stageLabel: WORDS.stage,
  variants: {
    default: { label: WORDS.variants.default, caption: WORDS.caption.default, keys: WORDS.keys.default },
    fixed: { label: WORDS.variants.fixed, caption: WORDS.caption.fixed, keys: WORDS.keys.fixed },
  },
};

export const MODELS: FigureModels = {
  default: modelFromTrace(FIGURE, TRACES.buggy),
  fixed: modelFromTrace(FIGURE, TRACES["fixed-witness"]),
};

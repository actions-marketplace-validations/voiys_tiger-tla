/**
 * ticket (Learn chapter 2, "One ticket, two buyers"): the spec LastTicket as the reader has it, drawn as a
 * small ticket tower between two card readers. A pure function of ANY state the spec can reach, under any
 * condition the reader types into a Buy step: the lesson drives it with live checker results.
 *
 * MAPPING (state variable -> part -> motion, lamp or digits).
 *
 *   tickets              tower counter `counter`          digits: 1, 0, −1 (U+2212, the glyph the sentences use)
 *   tickets = 1          the ticket in the tower `ticket` stands in its holder; otherwise it has sunk out of
 *                                                         sight into the holder (z − SINK): the tower is empty
 *   b = "browsing"       reader head `head-b`, screen     dark: plain head, empty grey screen
 *   b = "buying"         `head-b` (fig-lit), `screen-b`   lit: the head's lit tones and an ink-filled screen
 *                        (fig-hide)
 *   b = "done"           stub `stub-b`                    a ticket stub has risen RISE out of the head's slot
 *   violating state      `lamp`, `counter` (fig-lamp),    red (fills and digits; ink outlines stay ink). The red
 *                        `stub-b` of the buyer who        stub is the buyer whose step went INTO the violating
 *                        became "done" in that step       state, read from the two states, never assumed.
 *
 * Nothing in the pose depends on which spec ran: a buyer who is "buying" at tickets = 0 looks the same
 * whether their Buy step will be allowed or not.
 *
 * PARTS (drawn in build.ts):
 *   base        bench plate on 4 feet (flange + foot), inset groove, 4 corner screws with rings
 *   structure   tower plinth with kick slots and a cable gland, body with door seam, hinges, side vents and a
 *               data plate, lock plate, cornice with corner screws, crown with vent slots; window frame:
 *               tray lip, 2 stiles, top rail; window recess (back, left wall, floor)
 *   mechanism   ticket holder with its slot, 2 flat cables from the reader bases into the tower
 *   controls    counter bezel with a deep digit window and 4 screws, knurled reset knob; lamp base, lens, cap;
 *               per reader: base flange (bolts), lower collar, post, upper collar, yoke, head with screen
 *               recess, name plate, card-swipe bezel and stub slot
 *   subject     the ticket in the tower, 2 stubs (printed lines, perforation)
 */
import { asInt, asOneOf, parseVars } from "../runtime/tla.ts";
import { isViolation, modelFromTrace } from "../runtime/trace.ts";
import type { CardMeta, FigureContext, FigureDef, FigureModels, Point3, Pose, StepInfo } from "../runtime/types.ts";
import { TRACES } from "./trace.gen.ts";

export const BUYERS = ["alice", "bob"] as const;
export type Buyer = (typeof BUYERS)[number];
export const STATUSES = ["browsing", "buying", "done"] as const;
export type Status = (typeof STATUSES)[number];
/** The counts the drawing can show: the counter has room for exactly these. */
export const COUNTS = [1, 0, -1] as const;

/** Travel of the moving parts, in world units (shared with build.ts). */
export const SINK = 18;
export const RISE = 20;

const MINUS = "−";
/** A count as the machine and the sentences print it: a real minus sign. */
export const countText = (value: number): string => (value < 0 ? `${MINUS}${-value}` : String(value));

// ---------------------------------------------------------------------------
// Words: every user-visible string of this figure.
// ---------------------------------------------------------------------------

const STEP_COUNT = TRACES.buggy.states.length - 1;
const STATES_CHECKED = TRACES.buggy.totals.distinct;
const NAME: Readonly<Record<Buyer, string>> = { alice: "Alice", bob: "Bob" };

export const WORDS = {
  title: "One ticket, two buyers",
  hint: "ARROW KEYS STEP · SPACE PLAYS",
  hintTouch: "TAP PLAY TO WATCH IT HAPPEN",
  /** Lettered on each reader's name plate (left Alice, right Bob). */
  names: NAME,
  caption: `Both buyers see the ticket before either one buys it, so both buy it and the count ends at ${countText(-1)}. ttla found these ${STEP_COUNT} steps after checking ${STATES_CHECKED} states.`,
  keys: ["lit reader · that buyer saw a ticket and is about to buy", "stub · that buyer bought a ticket", "red stub · a ticket that was not there"],
  /** aria-label of the drawing (build.ts puts it on the <svg>). */
  drawing: `A ticket tower holding one ticket, with a counter that shows how many are left and two card readers, one for Alice and one for Bob. It shows the ${STEP_COUNT} steps in which both buyers get the same ticket.`,
  /** aria-label of the stepper stage. */
  stage: `Last ticket example, ${STEP_COUNT} steps. Arrow keys step, Home and End jump to the ends, Space plays.`,
  /** The plate's one counter: "Start", then "Step {n} of {N}" (N = the steps of this run). */
  position: (step: number, steps: number): string => (step === 0 ? "Start" : `Step ${step} of ${steps}`),
  /** `{action}`; on the violating step `{action} · NeverOversold broken`. */
  readout: (action: string, rule: string | null): string => `${action}${rule ? ` · ${rule} broken` : ""}`,
  start: "One ticket left. Alice and Bob are both browsing.",
  checks: (b: Buyer): string => `${NAME[b]} saw a ticket. Looking didn't reserve it.`,
  checksToo: (b: Buyer): string => `${NAME[b]} saw it too. Still one left.`,
  buys: (b: Buyer): string => `${NAME[b]} bought it. The count is 0.`,
  buysMissing: (b: Buyer): string => `${NAME[b]} bought a ticket that wasn't there. The count is ${countText(-1)}.`,
} as const;

// ---------------------------------------------------------------------------
// The figure.
// ---------------------------------------------------------------------------

export interface View {
  readonly tickets: (typeof COUNTS)[number];
  readonly status: Readonly<Record<Buyer, Status>>;
}

const VARS = ["tickets", "alice", "bob"] as const;
const ZERO: Point3 = [0, 0, 0];
const other = (b: Buyer): Buyer => (b === "alice" ? "bob" : "alice");

function readView(vars: Readonly<Record<string, string>>): View {
  const names = Object.keys(vars).sort();
  if (names.join() !== [...VARS].sort().join()) throw new Error(`ticket: expected the variables ${VARS.join(", ")}, got ${names.join(", ") || "none"}`);
  const v = parseVars(vars);
  const tickets = asInt(v.tickets, "tickets");
  if (!(COUNTS as ReadonlyArray<number>).includes(tickets)) throw new Error(`tickets: the tower's counter shows 1, 0 or ${countText(-1)}, got ${tickets}`);
  return {
    tickets: tickets as View["tickets"],
    status: { alice: asOneOf(v.alice, STATUSES, "alice"), bob: asOneOf(v.bob, STATUSES, "bob") },
  };
}

/** One step, read from the state before it and the state after it. */
type Move = { readonly kind: "checks" | "buys"; readonly buyer: Buyer };

function moveBetween(before: View, after: View, label: string | null, where: string): Move {
  const changed = BUYERS.filter((b) => before.status[b] !== after.status[b]);
  const fail = (why: string): never => {
    throw new Error(`ticket: ${where}: ${why} (tickets ${before.tickets} -> ${after.tickets}, alice ${before.status.alice} -> ${after.status.alice}, bob ${before.status.bob} -> ${after.status.bob})`);
  };
  if (changed.length !== 1) return fail(`expected exactly one buyer to change, ${changed.length} did`);
  const buyer = changed[0]!;
  const from = before.status[buyer];
  const to = after.status[buyer];
  let move: Move;
  if (from === "browsing" && to === "buying") {
    if (after.tickets !== before.tickets) fail("a Checks step changed the count");
    move = { kind: "checks", buyer };
  } else if (from === "buying" && to === "done") {
    if (after.tickets !== before.tickets - 1) fail("a Buys step did not take exactly one ticket");
    move = { kind: "buys", buyer };
  } else return fail(`${buyer} went from ${from} to ${to}, which no step of LastTicket does`);
  // The checker's label must agree with what the two states say (AliceChecks, BobBuys, ...).
  if (label !== null) {
    const expected = `${NAME[buyer]}${move.kind === "checks" ? "Checks" : "Buys"}`;
    if (label !== expected) fail(`the step is labelled ${label}, but the states say ${expected}`);
  }
  return move;
}

/** The step into `ctx.state`, or null at the first state of the run. */
function moveInto(ctx: FigureContext, view: View): Move | null {
  if (ctx.state.step === 0) return null;
  const previous = ctx.trace.states[ctx.state.step - 1];
  if (!previous) throw new Error(`ticket: ${ctx.trace.id} has no state before step ${ctx.state.step}`);
  return moveBetween(readView(previous.vars), view, ctx.state.action, `${ctx.trace.id} step ${ctx.state.step}`);
}

export const FIGURE: FigureDef<View> = {
  id: "ticket",
  read: readView,
  poseOf: (view, ctx): Pose => {
    const violated = isViolation(ctx);
    const into = moveInto(ctx, view);
    // The extra stub: whoever became "done" in the step that broke the rule.
    const culprit = violated && into?.kind === "buys" ? into.buyer : null;
    const move: Record<string, Point3> = { ticket: view.tickets >= 1 ? ZERO : [0, 0, -SINK] };
    const on: Record<string, boolean> = { lamp: violated, counter: violated && view.tickets < 0 };
    for (const b of BUYERS) {
      move[`stub-${b}`] = view.status[b] === "done" ? [0, 0, RISE] : ZERO;
      on[`stub-${b}`] = culprit === b;
      on[`head-${b}`] = view.status[b] === "buying";
      on[`screen-${b}`] = view.status[b] === "buying";
    }
    return { move, on, text: { counter: countText(view.tickets) } };
  },
  infoOf: (view, ctx): StepInfo => {
    const violated = isViolation(ctx);
    const steps = ctx.trace.states.length - 1;
    const readout = WORDS.readout(ctx.state.action ?? "Init", violated ? ctx.trace.violated : null);
    const position = WORDS.position(ctx.state.step, steps);
    const into = moveInto(ctx, view);
    let spoken: string;
    if (into === null) {
      if (view.tickets !== 1 || BUYERS.some((b) => view.status[b] !== "browsing")) throw new Error(`ticket: ${ctx.trace.id} does not start from Init (1 ticket, both browsing)`);
      spoken = WORDS.start;
    } else if (into.kind === "checks") {
      if (view.status[other(into.buyer)] === "browsing") {
        if (view.tickets < 1) throw new Error(`ticket: ${ctx.trace.id} step ${ctx.state.step}: ${into.buyer} checks with no ticket in the tower`);
        spoken = WORDS.checks(into.buyer);
      } else {
        if (view.tickets !== 1) throw new Error(`ticket: ${ctx.trace.id} step ${ctx.state.step}: "Still one left" with tickets = ${view.tickets}`);
        spoken = WORDS.checksToo(into.buyer);
      }
    } else spoken = view.tickets === 0 ? WORDS.buys(into.buyer) : WORDS.buysMissing(into.buyer);
    return { readout, spoken, violated, position };
  },
};

export const CARD: CardMeta = {
  title: WORDS.title,
  hint: WORDS.hint,
  hintTouch: WORDS.hintTouch,
  caption: WORDS.caption,
  keys: WORDS.keys,
  label: WORDS.drawing,
  stageLabel: WORDS.stage,
};

export const MODELS: FigureModels = {
  default: modelFromTrace(FIGURE, TRACES.buggy),
};

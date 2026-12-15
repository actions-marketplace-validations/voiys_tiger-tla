/**
 * checker (Fig 3 on the home page): the breadth-first search of the lease spec, stepped one level at a time.
 * Steps are search levels, not checker states, so MODELS.default is a StepperModel built straight from
 * `SEARCH.buggy` (the checker's own per-level statistics in lease/trace.gen.ts). No number is typed here.
 *
 * MAPPING (quantity -> part -> how it shows), steps 0..8 (COPY "Step sentences" 1..9; position "Start" ..
 * "After 7 steps", "Shortest way found"):
 *
 *   quantity                          part                                   shows as
 *   current level n                   lift carriage `lift` (lit, steps 0-7)  translate -z, one shelf (PITCH) per step: shelf 1,2,..8,8
 *   new states at level n             shelf n tally `tally-n`                digits, blank until filed: 1 3 7 15 26 34 36 23
 *   level n filed                     shelf n bundle `shelf-n` (fig-hide)    on from the step that files it (bundle length = count)
 *   states seen before (running)      bin tally `bin`                        digits 0 2 4 6 12 24 44 59
 *   any repeat yet                    pile in the bin `pile` (fig-hide)      on once the running total > 0
 *   a card stamped (fingerprint)      press ram `ram`                        no rest offset; `between` strokes it once per level expanded
 *   states on file (running)          readout only                           1 4 11 26 52 86 122 145
 *   the rule check fails              lamp lens on shelf 8 `lamp` (fig-lamp) red on the last step only
 *   the failing state                 shelf 8's flag face `fail` (fig-lamp)  red on the last step, ink outline kept
 *   the parent chain                  marker flag per shelf `mark-1..8`      parked inside the shelf's front rail; last step:
 *                                     (lit 1..7)                             rise RISE out of the slot, staggered 8 -> 1
 *                                                                            (x = the chain state's place among its level)
 *   the pointer chain                 `chain` (fig-hide)                     last step: one lit line through an eyelet on
 *                                                                            every raised flag, 8 up to 1, flags outlined bold
 *
 *   step  lift   tallies shown        bin  pile  lamp  markers   position / readout
 *   0     s1     1                    0    off   off   down      Start · 1 new · 1 on file
 *   1     s2     1 3                  2    on    off   down      After 1 step · 3 new · 4 on file
 *   2     s3     1 3 7                4    on    off   down      After 2 steps · 7 new · 11 on file
 *   3     s4     .. 15                6    on    off   down      After 3 steps · 15 new · 26 on file
 *   4     s5     .. 26                12   on    off   down      After 4 steps · 26 new · 52 on file
 *   5     s6     .. 34                24   on    off   down      After 5 steps · 34 new · 86 on file
 *   6     s7     .. 36                44   on    off   down      After 6 steps · 36 new · 122 on file
 *   7     s8     .. 23                59   on    off   down      After 7 steps · 23 new · 145 on file
 *   8     s8     all 8                59   on    RED   up+chain  Shortest way found · an older save got through ·
 *                                                                7 steps back to the start
 *                                                         (8 red)
 *
 * With the sound off: the lit carriage walks down the shelves one at a time and a shelf only gets a
 * number when the carriage reaches it (nearest levels first); repeats pile up in the bin and its count
 * climbs; at the end the lamp and the flag on the lowest shelf go red, one flag per shelf pops out of its
 * rail, and a lit line runs from the red flag back up through every flag to the start.
 *
 * PARTS (build.ts), 129 solids; lines and dots (grooves, seams, slots, screws, ticks) come with them:
 *   base (11)       bench plate, 4 feet (flange + foot), groove, 4 corner screws with rings, ruler strip
 *                   with ticks, label plate with rule lines; halos under cabinet, press and bin
 *   structure (30)  cabinet: plinth, back panel, left and right side panels (dado lines, screws, 8 entrance
 *                   slots where the carriage docks), top board, crown with a groove and a card holder, face
 *                   frame column, left stile with the depth ruler (long tick at every shelf floor), 8 shelf
 *                   boards, 8 front rails (the marker's slot in each), 8 card rods
 *                   lift: lead-screw post and guide post on collars, yoke bolted to the crown, crank
 *                   (hub, arm, knob)
 *   mechanism (25)  carriage: 2 guide shoes, body with rivets, platform, back cheek, fence, the card deck it
 *                   carries; press: pedestal with access door, base plate with 4 bolts, column with seams,
 *                   head with a maker's plate, collar, ram + stamp face (moving), die with a card on it,
 *                   handle arm + knurled knob; chute floor and two walls on a leg
 *   controls (12)   8 brass tally plates with windows (digits), bin tally plate, lamp foot, housing, lens
 *   subject (34)    8 slip bundles (length = states filed at that level) with 8 follower plates, the bin
 *                   (4 walls, handle) with its discard pile, 8 marker flags (shelf 8's red, the rest lit) and
 *                   the pointer chain with an eyelet per flag
 *   bench (10)      tray of blank cards waiting to be stamped (floor, 4 walls, stack), ink pad tin with felt,
 *                   its lid, label plate with rule lines
 */
import { SEARCH, TRACES } from "../lease/trace.gen.ts";
import type { CardMeta, FigureModels, Point3, Pose, StepInfo, StepperModel } from "../runtime/types.ts";

const STATS = SEARCH.buggy;
const CHAIN = STATS.violatingChain;
if (!CHAIN) throw new Error("checker: SEARCH.buggy has no violating chain");

/** Per-level counts, straight from the checker. */
export const LEVELS: ReadonlyArray<{ readonly level: number; readonly fresh: number; readonly generated: number; readonly repeats: number }> = STATS.levels.map((l) => ({
  level: l.level,
  fresh: l.distinct,
  generated: l.generated,
  repeats: l.duplicates,
}));
export const SHELVES = LEVELS.length;
if (SHELVES !== 8) throw new Error(`checker: the cabinet has 8 shelves, the search has ${SHELVES} levels`);
const LAST_LEVEL = LEVELS[SHELVES - 1]!.level;
const FAIL_LEVEL = CHAIN[CHAIN.length - 1]!.level;
if (FAIL_LEVEL !== LAST_LEVEL) throw new Error(`checker: the failing state is at level ${FAIL_LEVEL}, the search ends at ${LAST_LEVEL}`);

const running = (values: ReadonlyArray<number>): number[] => values.reduce<number[]>((acc, v) => [...acc, (acc[acc.length - 1] ?? 0) + v], []);
/** States on file after each level (1, 4, 11, …). */
export const FILED = running(LEVELS.map((l) => l.fresh));
/** States sent to the bin after each level (0, 2, 4, …). */
export const BINNED = running(LEVELS.map((l) => l.repeats));
export const GENERATED = running(LEVELS.map((l) => l.generated));
/** Steps back from the failing state to the start: the trace in Fig 1. */
export const BACK = CHAIN.length - 1;

/**
 * Where the chain's state sits among the states of its level (0-based, in filing order). Graph indices
 * are given out in filing order, so a level's states hold one contiguous block of indices.
 */
export const CHAIN_PLACE: ReadonlyArray<number> = CHAIN.map((link, index) => {
  if (link.level !== index + 1) throw new Error(`checker: chain link ${index} is at level ${link.level}`);
  const before = index === 0 ? 0 : FILED[index - 1]!;
  const place = link.index - before;
  if (place < 0 || place >= LEVELS[index]!.fresh) throw new Error(`checker: chain state ${link.index} is not among level ${link.level}'s states`);
  return place;
});

/** World geometry the model shares with build.ts. */
export const PITCH = 22;
/** How far a marker flag rises on the last step. */
export const RISE = 7;
/** How far the ram strokes down onto the card. */
export const STROKE = 7.4;

if (LEVELS[1]!.fresh !== 3) throw new Error(`checker: step 2's sentence names three first moves, the search found ${LEVELS[1]!.fresh}`);

/**
 * Every user-visible string (COPY.md v5, "Fig 3 plate: `checker`"). Numbers are filled in from SEARCH.
 * The figure label ("Fig 3") belongs to the page that shows the figure, so it is not here. The one word
 * home and docs say differently is a slot, `{{snapshot}}` (runtime/terms.ts): home "snapshot", docs "state".
 */
export const WORDS = {
  title: "THE SEARCH BEHIND THE LATE SAVE",
  hint: "ARROW KEYS STEP · SPACE PLAYS",
  hintTouch: "USE THE BUTTONS TO STEP",
  /** The plate's one counter: "Start", "After 1 step" ... "After 7 steps", then "Shortest way found". */
  position: (step: number, last: number): string => (step === 0 ? "Start" : step === last ? "Shortest way found" : `After ${step} ${step === 1 ? "step" : "steps"}`),
  readout: (fresh: number, filed: number): string => `${fresh} new · ${filed} on file`,
  readoutLast: (back: number): string => `an older save got through · ${back} steps back to the start`,
  caption: (failLevel: number, back: number): string =>
    `Each card is one {{snapshot}} of the two servers in the late save. The top shelf is the start, and each shelf below it is one more step. ` +
    `The first bad save is on shelf ${failLevel}, which is ${back} steps from the start.`,
  keys: [
    "number on a shelf · how many new {{snapshots}} are on it",
    "bin · steps that led somewhere already on file",
    "lit line · the way from the start to the bad save",
  ],
  /** aria-label of the drawing (build.ts puts it on the <svg>). */
  drawing: (shelves: number, failLevel: number): string =>
    `A filing cabinet with ${shelves} shelves, one for each round of the search, and a bin for repeats. ` +
    `It shows the search for the late save filling one shelf at a time until a {{snapshot}} on shelf ${failLevel} breaks the rule.`,
  /** aria-label of the stepper stage. */
  stepper: (frames: number): string => `Search for the late save, ${frames} frames. Arrow keys step, Home and End jump to the ends, Space plays.`,
  /** One sentence per step (COPY "Step sentences" 1..9); the runtime speaks "{position}: {sentence}". */
  steps: [
    () => "The starting {{snapshot}} goes on the top shelf: no tickets, nothing saved.",
    () => "Only three things can happen first: time passes, server 1 gets a ticket, or server 2 does.",
    () => `From each of those, ttla tries every next step and files the ${LEVELS[2]!.fresh} {{snapshots}} it has not seen before.`,
    () => `${LEVELS[3]!.fresh} more are new, and anything already on file goes in the bin.`,
    () => `${LEVELS[4]!.fresh} more, and every {{snapshot}} so far follows the rule.`,
    () => `${LEVELS[5]!.fresh} more, among them one where both servers have started saving.`,
    () => `${LEVELS[6]!.fresh} more, among them one where server 2's save is in and server 1's is still on its way.`,
    () => `One of the ${LEVELS[7]!.fresh} new {{snapshots}} has ticket 2 saved and then ticket 1, so the rule is broken and the search stops.`,
    () => `ttla follows the broken {{snapshot}} back to the start, one shelf at a time. Those ${BACK} steps are the replay.`,
  ],
} as const;

/** Steps: the starting state filed, one per level expanded, then the chain raised. */
export const STEPS = SHELVES + 1;
if (WORDS.steps.length !== STEPS) throw new Error(`checker: ${WORDS.steps.length} step sentences for ${STEPS} steps`);
const LAST = STEPS - 1;

/** Which level is on the lift (and was just filed) at a step. */
const levelAt = (step: number): number => Math.min(step, SHELVES - 1) + 1;
const ZERO: Point3 = [0, 0, 0];

function stateAt(step: number): Pose {
  if (!Number.isInteger(step) || step < 0 || step > LAST) throw new Error(`checker: no step ${step}`);
  const level = levelAt(step);
  const end = step === LAST;
  const move: Record<string, Point3> = { lift: [0, 0, -(level - 1) * PITCH], ram: ZERO };
  const on: Record<string, boolean> = { lift: !end, lamp: end, fail: end, chain: end, pile: BINNED[level - 1]! > 0 };
  const text: Record<string, string> = { bin: String(BINNED[level - 1]) };
  for (let shelf = 1; shelf <= SHELVES; shelf++) {
    const filed = shelf <= level;
    text[`tally-${shelf}`] = filed ? String(LEVELS[shelf - 1]!.fresh) : "";
    on[`shelf-${shelf}`] = filed;
    on[`mark-${shelf}`] = end;
    move[`mark-${shelf}`] = end ? [0, 0, RISE] : ZERO;
  }
  return { move, on, text };
}

function infoAt(step: number): StepInfo {
  if (!Number.isInteger(step) || step < 0 || step > LAST) throw new Error(`checker: no step ${step}`);
  const level = levelAt(step);
  const end = step === LAST;
  return {
    readout: end ? WORDS.readoutLast(BACK) : WORDS.readout(LEVELS[level - 1]!.fresh, FILED[level - 1]!),
    spoken: WORDS.steps[step]!(),
    violated: end,
    position: WORDS.position(step, LAST),
  };
}

const clamp01 = (t: number): number => Math.min(1, Math.max(0, t));
const smooth = (t: number): number => {
  const x = clamp01(t);
  return x * x * (3 - 2 * x);
};
/** `t` mapped onto [from, to] of the tween, smoothed. */
const phase = (t: number, from: number, to: number): number => smooth((t - from) / (to - from));
const mix = (a: Point3, b: Point3, s: number): Point3 => [a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s, a[2] + (b[2] - a[2]) * s];

/**
 * In flight: the ram strokes once while a level is expanded (only when the lift changes shelf), then the
 * lift travels to the new shelf; on the way to the last step the flags rise one after another from
 * shelf 8 back up to shelf 1.
 */
function between(from: Pose, to: Pose, t: number): Pose["move"] {
  const out: Record<string, Point3> = {};
  const liftFrom = from.move.lift ?? ZERO;
  const liftTo = to.move.lift ?? ZERO;
  out.lift = mix(liftFrom, liftTo, phase(t, 0.3, 1));
  // a level is expanded only on the way down; stepping back does not stamp
  const stamps = liftTo[2] < liftFrom[2];
  out.ram = stamps && t < 0.4 ? [0, 0, -STROKE * Math.sin((Math.PI * t) / 0.4)] : ZERO;
  for (let shelf = 1; shelf <= SHELVES; shelf++) {
    const key = `mark-${shelf}`;
    const start = (SHELVES - shelf) * 0.075;
    out[key] = mix(from.move[key] ?? ZERO, to.move[key] ?? ZERO, phase(t, start, start + 0.45));
  }
  return out;
}

const search: StepperModel = { count: STEPS, stateAt, infoAt, between };

export const CARD: CardMeta = {
  title: WORDS.title,
  hint: WORDS.hint,
  hintTouch: WORDS.hintTouch,
  caption: WORDS.caption(FAIL_LEVEL, BACK),
  keys: WORDS.keys,
  label: WORDS.drawing(SHELVES, FAIL_LEVEL),
  stageLabel: WORDS.stepper(STEPS),
};

export const MODELS: FigureModels = { default: search };

/** The first state, for the test that keeps step 1's words true to the trace. */
export const START = TRACES.buggy.states[0]!;

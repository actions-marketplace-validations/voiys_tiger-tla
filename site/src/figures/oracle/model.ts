/**
 * oracle (Fig 4 on the home page): a recorded run of a payment service checked line by line against the retry spec.
 * The object is a reel-to-reel tape reader lying on a bench. The service's log is the tape, one frame
 * per logged line; each step pushes one line through a real `@tiger-tla/core` TraceSession
 * (`session.gen.ts`, written by `data.build.ts` through `bun run traces`). Steps are log lines, not
 * checker states, so this module builds the two `StepperModel`s directly from that data.
 *
 * MAPPING (session data -> part -> motion, lamp or digits), every step of both runs. The pin bank stands at the
 * front of the deck: one tall flag pin per candidate (PINS = the most candidates on any line of either run),
 * a count window beside it, and the clamp on the bank's left end over the read position.
 *
 *   run          line  action         att chg  fit  tape-frames  pins up  count  clamp  exp obs  counter  red / green
 *   two charges   1    (Init)          0   0    1    +0 pitch      1        1      up     -   -    01       -
 *   two charges   2    Send            1   0    1    +1            1        1      up     -   -    02       -
 *   two charges   3    Timeout         1   0    1    +2            1        1      up     -   -    03       -
 *   two charges   4    Send            2   0    1    +3            1        1      up     -   -    04       -
 *   two charges   5    ServerCharges   2   1    2    +4            2        2      up     -   -    05       -
 *   two charges   6    ServerCharges   2   2    0    +5            0        0      DOWN   1   2*   06       clamp, read frame, obs digit red (exit 20)
 *   one charge   1-5   as above                                              (same poses as lines 1-5 above)
 *   one charge    6    ServerCharges   2   1    1    +5            1        1      up     -   -    06       -
 *   one charge    7    GetReply        2   1    2    +6            2        2      up     -   -    07       green lamp (exit 0)
 *   ("-" is a blank window; frames not yet read are faint, so frame 7 of the two-charge run stays faint)
 *
 *   line n            -> tape-frames slides +x by n-1 pitches: frame n sits at the read position, in front of the head
 *   attempts, charges -> punched on every frame (bottom and top track); the two logs differ in one hole
 *   candidates        -> pin-k (flag) and pin-k-rod rise LIFT when k <= fit; raised is lit, lowered is dark;
 *                        the count window beside the bank shows the same number
 *   fit = 0           -> the clamp drops LIFT with the last pin and its jaw lands on the tape at the read frame;
 *                        its windows show expected and observed charges; clamp, read frame and obs digit red
 *   finish ok         -> the passed lamp on the count box turns green on the passing run's last line
 *
 * PARTS (49 solids).
 *   base (10):      4 foot flanges, 4 feet, deck plinth, deck case
 *   structure (9):  faceplate, counter bezel, reset key, 2 transport keys, reader head lower and upper course,
 *                   head cap, bank base
 *   mechanism (25): 2 reels x (bottom flange, wound pack, top flange with three windows, hub with drive dogs),
 *                   2 guide rollers x (base, sleeve, top flange), back plate, cap rail, count box, 2 pin collars,
 *                   2 pin rods, 2 flag caps, clamp head, clamp jaw
 *   controls (3):   lamp housing, lens, the lens again in green over it
 *   subject (2):    the tape ribbon (pack to roller to roller to pack), the read-frame patch
 *   lines and dots: case seam, screws with rings, vents, frame borders, punched holes, flange windows with wound
 *                   layers, read-gap marks, pin slots with up and down ticks, exp/obs engraving, knurls.
 */
import { RUNS } from "./session.gen.ts";
import type { CheckedLine, CheckedRun } from "./run.ts";
import type { CardMeta, FigureModels, Point3, Pose, StepInfo, StepperModel } from "../runtime/types.ts";

/** World units the tape moves per log line (one frame). */
export const PITCH = 14;
/** How far a pin rises; the clamp, on the same bank, falls the same distance when the last pin drops. */
export const LIFT = 30;
const TRACKS = ["attempts", "charges"] as const;
export type Track = (typeof TRACKS)[number];

const WORD = ["no", "one", "two", "three", "four"];
const word = (k: number): string => {
  const w = WORD[k];
  if (w === undefined) throw new Error(`oracle: no word for ${k}`);
  return w;
};
const pinsUp = (k: number): string => `${k} ${k === 1 ? "pin" : "pins"} up`;

/**
 * Every user-visible word of this figure, from design/COPY.md "Fig 4 plate: oracle" (the page assigns the
 * "Fig n" label). Every number in them comes from the session data; each step sentence checks the facts it
 * states and throws if the data no longer match it.
 */
export const WORDS = {
  title: "ONE PAYMENT, CHECKED LINE BY LINE",
  hint: "ARROW KEYS STEP · SPACE PLAYS",
  hintTouch: "USE THE BUTTONS TO STEP",
  variants: { default: "A run with two charges", fixed: "A run with one charge" },
  /** The position text, the only counter on the plate: "Line {n} of {7}" (the log's length, in both runs). */
  position: (line: number, lines: number): string => `Line ${line} of ${lines}`,
  caption:
    "The tape is the app's log, one line per frame. Each raised pin is one way things could be right now, after every line read so far. The log does not record everything, so sometimes two pins are up.",
  captionEnd: {
    default: (line: number): string => `Line ${line} shows a second charge for the same payment. Every pin drops and ttla stops there.`,
    fixed: (lines: number): string => `All ${lines} lines are allowed.`,
  },
  keys: ["raised pins · ways things could be right now", "clamp · the first line that is not allowed"],
  drawing: "A tape reader. The tape is an app's log, one line per frame, and the raised pins show how many ways things could be right now, given the lines read so far.",
  stepper: (lines: number): string => `Log check, ${lines} lines. Arrow keys step, Home and End jump to the ends, Space plays.`,
  /** `{action} · {k} pins up`; the first line carries no action, so it is the pin count alone. */
  readout: (l: CheckedLine): string => (l.action ? `${l.action} · ${pinsUp(l.candidates)}` : pinsUp(l.candidates)),
  readoutDiverged: (d: { readonly variable: string; readonly expected: string; readonly observed: string }): string => `${d.variable}: expected ${d.expected}, observed ${d.observed}`,
  readoutPassed: (l: CheckedLine): string => `${l.action ?? ""} · every line allowed`,
  /** One sentence per line, lines 1 to 5 shared by both runs, then each run's own line 6 (and 7). */
  steps: [
    (l: CheckedLine): string => `The app hasn't tried to pay yet and no money has been taken, so ${word(l.candidates)} pin is up.`,
    (l: CheckedLine): string => `The app asks the service to take payment, and ${word(l.candidates)} pin stays up.`,
    (l: CheckedLine): string => `The app stops waiting, but the request is still on its way, and ${word(l.candidates)} pin stays up.`,
    (l: CheckedLine): string => `The app tries again, and the ${word(l.candidates)} raised pin now means both requests are on the way.`,
    (l: CheckedLine): string => `The service charges once, but either request could have reached it first, so ${word(l.candidates)} pins are up.`,
    (l: CheckedLine): string => `Whichever request came first, the service has now handled both and charged once, so ${word(l.candidates)} pin is up again.`,
    (l: CheckedLine): string => `The app shows "Paid" and either reply could have arrived, so ${word(l.candidates)} pins are up and the whole log passes.`,
  ],
  diverged: (l: CheckedLine): string => `Line ${l.line} shows a second charge for the same payment, so every pin drops and ttla stops here.`,
} as const;

/** What each fixed sentence in WORDS.steps states, by line: the action it narrates and the pins it counts. */
const NARRATES: ReadonlyArray<{ readonly action: string | null; readonly pins: number }> = [
  { action: null, pins: 1 },
  { action: "Send", pins: 1 },
  { action: "Timeout", pins: 1 },
  { action: "Send", pins: 1 },
  { action: "ServerCharges", pins: 2 },
  { action: "ServerCharges", pins: 1 },
  { action: "GetReply", pins: 2 },
];

function sentenceOf(l: CheckedLine): string {
  const says = NARRATES[l.line - 1];
  if (!says || says.action !== l.action) throw new Error(`oracle: line ${l.line} is ${l.action}, the sentence narrates ${says?.action}`);
  if (l.status === "diverged") {
    const diff = l.diffs.find((d) => d.variable === "charges");
    if (!diff || l.candidates !== 0 || Number(diff.observed) !== Number(diff.expected) + 1) throw new Error(`oracle: line ${l.line} diverged, but not on a second charge`);
    return WORDS.diverged(l);
  }
  if (l.status !== "ok") throw new Error(`oracle: line ${l.line} status ${l.status}`);
  if (l.candidates !== says.pins) throw new Error(`oracle: line ${l.line} has ${l.candidates} pins up, the sentence says ${says.pins}`);
  if (l.line === 7 && l.fields.client !== "paid") throw new Error(`oracle: line 7 client is ${l.fields.client}, the sentence says Paid`);
  return WORDS.steps[l.line - 1]!(l);
}

// ---------------------------------------------------------------------------
// Punched holes: each frame carries its line's attempts (bottom track) and charges (top track).
// Holes both logs share are drawn fixed; a hole only one log has is a switchable part.
// ---------------------------------------------------------------------------

interface HoleSlot {
  readonly frame: number;
  readonly track: Track;
  readonly slot: number;
  /** Part id when the two logs disagree about this hole, else null (always punched). */
  readonly part: string | null;
}

const countOf = (run: CheckedRun, frame: number, track: Track): number => run.log[frame - 1]?.fields[track] ?? 0;

export function holeSlots(): HoleSlot[] {
  const out: HoleSlot[] = [];
  for (let frame = 1; frame <= Math.max(RUNS.diverging.log.length, RUNS.conforming.log.length); frame++) {
    for (const track of TRACKS) {
      const a = countOf(RUNS.diverging, frame, track);
      const b = countOf(RUNS.conforming, frame, track);
      for (let slot = 0; slot < Math.max(a, b); slot++) out.push({ frame, track, slot, part: slot < Math.min(a, b) ? null : `hole-${frame}-${track}-${slot}` });
    }
  }
  return out;
}

/** Frames on the tape: one per line of the longer log. */
export const FRAMES = Math.max(RUNS.diverging.log.length, RUNS.conforming.log.length);

/** One pin per candidate: as many pins as the most spec states that fit any line of either run (no spares). */
export const PINS = Math.max(...RUNS.diverging.lines.map((l) => l.candidates), ...RUNS.conforming.lines.map((l) => l.candidates));

// ---------------------------------------------------------------------------
// Poses
// ---------------------------------------------------------------------------

function poseOf(run: CheckedRun, l: CheckedLine, passed: boolean): Pose {
  const diverged = l.status === "diverged";
  if (l.candidates > PINS) throw new Error(`oracle: ${l.candidates} states fit, the bank has ${PINS} pins`);
  if (diverged !== (l.candidates === 0)) throw new Error(`oracle: line ${l.line} is ${l.status} with ${l.candidates} states`);
  // The clamp sits on the pin bank: it is up while any pin is up and falls with the last one.
  const move: Record<string, Point3> = {
    "tape-frames": [(l.line - 1) * PITCH, 0, 0],
    clamp: [0, 0, l.candidates === 0 ? -LIFT : 0],
  };
  const on: Record<string, boolean> = { "clamp-body": diverged, "frame-red": diverged, "observed-lamp": diverged, "lamp-pass": passed };
  for (let k = 1; k <= PINS; k++) {
    const up = k <= l.candidates;
    move[`pin-${k}`] = [0, 0, up ? LIFT : 0];
    move[`pin-${k}-rod`] = [0, 0, up ? LIFT : 0];
    on[`pin-${k}`] = up;
    on[`pin-${k}-rod`] = up;
    on[`pin-${k}-down`] = !up;
  }
  // A frame is drawn faint until the head has read it; frame 7 of the run that stops at line 6 stays faint.
  for (let frame = 1; frame <= FRAMES; frame++) on[`frame-${frame}-read`] = frame <= l.line;
  for (const hole of holeSlots()) {
    if (!hole.part) continue;
    const punched = countOf(run, hole.frame, hole.track) > hole.slot;
    on[hole.part] = punched;
    on[`${hole.part}-read`] = punched && hole.frame <= l.line;
  }
  const diff = l.diffs[0];
  const text: Record<string, string> = {
    counter: String(l.line).padStart(2, "0"),
    count: String(l.candidates),
    expected: diverged && diff ? diff.expected : "",
    observed: diverged && diff ? diff.observed : "",
  };
  return { move, on, text };
}

function infoOf(run: CheckedRun, l: CheckedLine, passed: boolean): StepInfo {
  const diverged = l.status === "diverged";
  const diff = l.diffs[0];
  const readout = diverged && diff ? WORDS.readoutDiverged(diff) : passed ? WORDS.readoutPassed(l) : WORDS.readout(l);
  return { readout, spoken: sentenceOf(l), violated: diverged, position: WORDS.position(l.line, run.log.length) };
}

/** 0..1 within [a, b] of an already eased t, smoothed at both ends. */
const stage = (t: number, a: number, b: number): number => {
  const x = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return x * x * (3 - 2 * x);
};
const mix = (a: Point3 | undefined, b: Point3 | undefined, t: number): Point3 => {
  const p = a ?? [0, 0, 0];
  const q = b ?? [0, 0, 0];
  return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t];
};

/**
 * In-flight order. Forward: the tape advances a frame, then the pins move, and the clamp with the last pin
 * (one event in one place). Backward the other way round: pins and clamp first, then the tape.
 */
const between: NonNullable<StepperModel["between"]> = (from, to, t) => {
  const forward = (to.move["tape-frames"]?.[0] ?? 0) >= (from.move["tape-frames"]?.[0] ?? 0);
  const [tape, pins] = forward ? [stage(t, 0, 0.5), stage(t, 0.45, 1)] : [stage(t, 0.45, 1), stage(t, 0, 0.55)];
  const out: Record<string, Point3> = {};
  for (const key of new Set([...Object.keys(from.move), ...Object.keys(to.move)])) {
    out[key] = mix(from.move[key], to.move[key], key === "tape-frames" ? tape : pins);
  }
  return out;
};

function modelOf(run: CheckedRun): StepperModel {
  const lines = run.lines;
  if (lines.length === 0) throw new Error(`oracle: ${run.file} pushed no lines`);
  const last = lines[lines.length - 1]!;
  const passedAt = run.finish?.status === "ok" && run.finish.exitCode === 0 ? lines.length - 1 : -1;
  if (last.status === "ok" && passedAt < 0) throw new Error(`oracle: ${run.file} ended ok but finish() did not pass`);
  const at = (step: number): CheckedLine => {
    const line = lines[step];
    if (!line) throw new Error(`oracle: no step ${step} in ${run.file}`);
    return line;
  };
  return {
    count: lines.length,
    stateAt: (step) => poseOf(run, at(step), step === passedAt),
    infoAt: (step) => infoOf(run, at(step), step === passedAt),
    between,
  };
}

const divergedLine = RUNS.diverging.lines[RUNS.diverging.lines.length - 1]!;
if (divergedLine.status !== "diverged") throw new Error("oracle: diverging.ndjson did not diverge");

/** The caption for the "A run with one charge" variant. */
export const CAPTION_FIXED = `${WORDS.caption} ${WORDS.captionEnd.fixed(RUNS.conforming.finish?.linesProcessed ?? 0)}`;
const CAPTION_DEFAULT = `${WORDS.caption} ${WORDS.captionEnd.default(divergedLine.line)}`;

export const CARD: CardMeta = {
  title: WORDS.title,
  hint: WORDS.hint,
  hintTouch: WORDS.hintTouch,
  caption: CAPTION_DEFAULT,
  keys: WORDS.keys,
  label: WORDS.drawing,
  stageLabel: WORDS.stepper(RUNS.diverging.log.length),
  stepUnit: "lines",
  variants: {
    default: { label: WORDS.variants.default, caption: CAPTION_DEFAULT, keys: WORDS.keys },
    fixed: { label: WORDS.variants.fixed, caption: CAPTION_FIXED, keys: WORDS.keys },
  },
};

/** default: the run whose line 6 no spec state fits; fixed: the run that passes. Labels: WORDS.variants. */
export const MODELS: FigureModels = {
  default: modelOf(RUNS.diverging),
  fixed: modelOf(RUNS.conforming),
};

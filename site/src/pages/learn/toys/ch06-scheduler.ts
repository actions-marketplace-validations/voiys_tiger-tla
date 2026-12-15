/**
 * Chapter 6 toy: two workers share one CPU. Alice and Bob each walk a lane
 * from idle to waiting to running; the CPU is a socket at the end of the lanes
 * and the worker running sits in it. A local JS replica of FairScheduler's
 * Next relation runs the steps; the unfair scheduler always prefers Bob, which
 * weak fairness (WF_vars(Next)) allows. Under the starter spec Bob can loop
 * forever while Alice waits: the tally of Bob's turns grows and, from the
 * second loop, the sentence says the progress rule is broken. Under the fixed
 * spec (SF_vars(Enter(w))) the scheduler must let Alice in once she has been
 * skipped. The fairness clause is read from the spec the studio shows.
 *
 * Primary: "Run the unfair scheduler" (press again to stop). DOM only inside the mount.
 */
import type { BilingualSpec, ToyController, ToyMountContext } from "../../../contracts.ts";
import { createSpringSet, r2, STEP_PACE_MS, svg } from "../engine/motion.ts";
import { createToyChrome } from "./chrome.ts";
import { createReadyGate, createStudioSync, markTagged, mergeCtx, parseFunctionValue, unquote, type TaggedButton } from "./ch05to08-kit.ts";

type Worker = "alice" | "bob";
type Status = "idle" | "waiting" | "running";
type Kind = "Want" | "Enter" | "Leave";

const WORKERS: ReadonlyArray<Worker> = ["alice", "bob"];
const KINDS: ReadonlyArray<Kind> = ["Want", "Enter", "Leave"];
const STATIONS: ReadonlyArray<Status> = ["idle", "waiting", "running"];

interface SchedState {
  readonly status: Readonly<Record<Worker, Status>>;
  readonly lock: "free" | Worker;
}

const initialState = (): SchedState => ({ status: { alice: "idle", bob: "idle" }, lock: "free" });

/** True when line 28 uses strong fairness on Enter (the fixed spec). */
export const usesStrongFairness = (spec: BilingualSpec): boolean =>
  spec.lines.some((line) => line.role === "spec" && /SF_vars\s*\(\s*Enter/.test(line.tla));

const enabled = (st: SchedState, kind: Kind, w: Worker): boolean => {
  switch (kind) {
    case "Want":
      return st.status[w] === "idle";
    case "Enter":
      return st.status[w] === "waiting" && st.lock === "free";
    case "Leave":
      return st.status[w] === "running";
  }
};

const apply = (st: SchedState, kind: Kind, w: Worker): SchedState => {
  switch (kind) {
    case "Want":
      return { status: { ...st.status, [w]: "waiting" }, lock: st.lock };
    case "Enter":
      return { status: { ...st.status, [w]: "running" }, lock: w };
    case "Leave":
      return { status: { ...st.status, [w]: "idle" }, lock: "free" };
  }
};

const tagOf = (kind: Kind, w: Worker): string => `${kind}("${w}")`;

/** Reads `status` / `lock` from a studio graph state; null when the spec on screen uses other shapes. */
export const schedFromValues = (values: Readonly<Record<string, string>>): SchedState | null => {
  const statusFn = parseFunctionValue(values.status);
  const alice = unquote(statusFn.alice) as Status;
  const bob = unquote(statusFn.bob) as Status;
  const lock = unquote(values.lock);
  if (!STATIONS.includes(alice) || !STATIONS.includes(bob)) return null;
  if (lock !== "free" && lock !== "alice" && lock !== "bob") return null;
  return { status: { alice, bob }, lock };
};

const sameSched = (a: SchedState, b: SchedState): boolean =>
  a.lock === b.lock && WORKERS.every((w) => a.status[w] === b.status[w]);

// Geometry
const LANE_Y: Readonly<Record<Worker, number>> = { alice: 72, bob: 176 };
const STATION_X: Readonly<Record<Status, number>> = { idle: 40, waiting: 140, running: 250 };
const CPU_X = 250;

const NAME: Readonly<Record<Worker, string>> = { alice: "Alice", bob: "Bob" };
const BUTTON_WORD: Readonly<Record<Kind, string>> = { Want: "Ask for the CPU", Enter: "Start running", Leave: "Finish" };

/** One plain sentence for a state of the scheduler spec (studio values). */
export const describeScheduler = (values: Readonly<Record<string, string>>): string => {
  const st = schedFromValues(values);
  if (st === null) return "Both workers are idle.";
  const one = (w: Worker): string => (st.status[w] === "idle" ? `${NAME[w]} is idle` : st.status[w] === "waiting" ? `${NAME[w]} is waiting for the CPU` : `${NAME[w]} is running`);
  return `${one("alice")}, ${one("bob")}.`;
};

export const labelScheduler = (values: Readonly<Record<string, string>>): string => {
  const st = schedFromValues(values);
  const short = (s: Status): string => ({ idle: "idle", waiting: "wait", running: "run" })[s];
  return st === null ? "?" : `A ${short(st.status.alice)} · B ${short(st.status.bob)}`;
};

export const mountFairSchedulerToy = (host: HTMLElement, initialCtx: ToyMountContext): ToyController => {
  let ctx = initialCtx;
  let strong = usesStrongFairness(ctx.spec);
  let sim = initialState();
  const studio = createStudioSync();
  const gate = createReadyGate();
  let bobLoops = 0;
  let skippedAliceEnter = 0;
  let forcedByGate = false;
  let lassoSeen = false;
  let auto: ReturnType<typeof setInterval> | null = null;

  const chrome = createToyChrome(host, { onHover: (action) => ctx.onHoverAction(action === null ? null : action.replace(/\(.*$/, "")) });
  const stage = svg("svg", {
    viewBox: "0 0 380 248",
    role: "img",
    "aria-label": "Two lanes, one for Alice and one for Bob, from idle to waiting to running. Both lanes end at one CPU socket that only one worker can sit in.",
    preserveAspectRatio: "xMidYMid meet",
  });
  chrome.stage.append(stage);

  // CPU: one socket the lanes lead into.
  stage.append(
    svg("rect", { class: "k-body", x: CPU_X - 34, y: 30, width: 68, height: 188 }),
    svg("text", { class: "k-text k-text--muted", x: CPU_X, y: 22, "text-anchor": "middle" }, "CPU"),
  );
  for (let i = 0; i < 6; i += 1) stage.append(svg("path", { class: "k-thin", d: `M ${CPU_X + 34} ${44 + i * 30} h 8 M ${CPU_X - 42} ${44 + i * 30} h 8` }));
  const socket = svg("rect", { class: "k-hole", x: CPU_X - 22, y: 100, width: 44, height: 48 });
  stage.append(socket);

  const pucks = WORKERS.map((w) => {
    const y = LANE_Y[w];
    stage.append(svg("line", { class: "k-soft", x1: 20, y1: y + 28, x2: CPU_X - 40, y2: y + 28 }));
    for (const st of STATIONS) {
      if (st === "running") continue;
      stage.append(svg("text", { class: "k-text k-text--muted", x: STATION_X[st], y: y + 48, "text-anchor": "middle" }, st));
    }
    const g = svg("g", {}, svg("rect", { class: "k-body", x: -22, y: -18, width: 44, height: 36 }), svg("text", { class: "k-text", y: 5, "text-anchor": "middle" }, NAME[w].charAt(0)));
    stage.append(g);
    return { w, g };
  });

  const tally = svg("text", { class: "k-text", x: 330, y: 132, "text-anchor": "middle" });
  stage.append(svg("text", { class: "k-text k-text--muted", x: 330, y: 104, "text-anchor": "middle" }, "Bob"), svg("text", { class: "k-text k-text--muted", x: 330, y: 160, "text-anchor": "middle" }, "turns"), tally);

  // ---- Controls ------------------------------------------------------------
  const buttons: Array<TaggedButton & { readonly kind: Kind; readonly w: Worker }> = [];
  const adversary = chrome.primary("Run the unfair scheduler", () => gate.run(ctx, toggleAuto));
  for (const w of WORKERS) {
    const group = chrome.group(NAME[w]);
    for (const kind of KINDS) {
      const tag = tagOf(kind, w);
      const node = chrome.button(BUTTON_WORD[kind], () => {
        // A manual step leaves the scheduler run, so its forced-progress verdict no longer applies.
        gate.cancel();
        forcedByGate = false;
        stopAuto();
        fire(kind, w);
      }, { group, action: tag, ariaLabel: `${BUTTON_WORD[kind]} (${tag})` });
      buttons.push({ node, tag, kind, w });
    }
  }
  chrome.button("Reset", () => {
    gate.cancel();
    resetSim(true);
  });

  const springs = createSpringSet((get) => {
    for (const puck of pucks) {
      const running = get(`${puck.w}run`);
      const x = get(`${puck.w}x`);
      const y = LANE_Y[puck.w] + (124 - LANE_Y[puck.w]) * running;
      puck.g.setAttribute("transform", `translate(${r2(x)} ${r2(y)})`);
    }
  });

  const syncView = (): void => {
    for (const w of WORKERS) {
      springs.set(`${w}x`, STATION_X[sim.status[w]]);
      springs.set(`${w}run`, sim.status[w] === "running" ? 1 : 0);
    }
    tally.textContent = String(bobLoops);
    tally.setAttribute("class", lassoSeen ? "k-text k-text--bad" : "k-text");
    for (const button of buttons) button.node.disabled = !enabled(sim, button.kind, button.w);
    adversary.textContent = auto === null ? "Run the unfair scheduler" : "Stop the scheduler";
    const fairness = strong ? "Strong fairness on Enter makes the scheduler let Alice in." : "Only weak fairness: the scheduler may skip Alice forever.";
    const plain = describeScheduler({ status: `[alice |-> "${sim.status.alice}", bob |-> "${sim.status.bob}"]`, lock: sim.lock === "free" ? '"free"' : `"${sim.lock}"` });
    chrome.say(
      forcedByGate
        ? `Alice could start ${skippedAliceEnter} times and was skipped, so strong fairness forced her in. Nobody starves.`
        : lassoSeen
          ? `Bob ran ${bobLoops} times while Alice waited, and this loop can go on forever, so Alice starves: the rule NoStarvation breaks.`
          : `${plain} ${fairness}`,
      lassoSeen && !forcedByGate ? "violated" : null,
    );
    chrome.readout([
      ["status", `[alice |-> "${sim.status.alice}", bob |-> "${sim.status.bob}"]`],
      ["lock", `"${sim.lock}"`],
    ]);
    markTagged(buttons, ctx);
  };

  function fire(kind: Kind, w: Worker): void {
    if (!enabled(sim, kind, w)) return;
    const prev = sim;
    sim = apply(sim, kind, w);
    if (w === "alice" && kind === "Enter") lassoSeen = false;
    // Bob finishing a turn while Alice waits: one more loop.
    if (w === "bob" && kind === "Leave" && prev.status.alice === "waiting") {
      bobLoops += 1;
      if (bobLoops >= 2 && !strong) lassoSeen = true;
    }
    syncView();
    ctx.onFireAction(tagOf(kind, w));
  }

  /** The unfair scheduler: always prefer Bob; Alice only moves when she must (or when strong fairness forces her in). */
  const adversaryStep = (): void => {
    if (sim.status.alice === "idle") {
      fire("Want", "alice");
      return;
    }
    const aliceCanEnter = enabled(sim, "Enter", "alice");
    if (aliceCanEnter && strong && skippedAliceEnter >= 2) {
      forcedByGate = true;
      fire("Enter", "alice");
      stopAuto();
      return;
    }
    const bobMove = KINDS.find((kind) => enabled(sim, kind, "bob"));
    if (bobMove !== undefined) {
      if (aliceCanEnter) skippedAliceEnter += 1;
      fire(bobMove, "bob");
      return;
    }
    const aliceMove = KINDS.find((kind) => enabled(sim, kind, "alice"));
    if (aliceMove !== undefined) fire(aliceMove, "alice");
  };

  function stopAuto(): void {
    if (auto !== null) clearInterval(auto);
    auto = null;
    syncView();
  }

  function toggleAuto(): void {
    if (auto !== null) {
      stopAuto();
      return;
    }
    if (forcedByGate || lassoSeen) resetSim(true);
    auto = setInterval(adversaryStep, STEP_PACE_MS);
    adversaryStep();
    syncView();
  }

  function clearLoopStory(): void {
    bobLoops = 0;
    skippedAliceEnter = 0;
    forcedByGate = false;
    lassoSeen = false;
  }

  /** Back to Init; `toStudio` also moves the studio there (Reset and replays, not spec swaps). */
  function resetSim(toStudio: boolean): void {
    if (auto !== null) clearInterval(auto);
    auto = null;
    sim = initialState();
    clearLoopStory();
    syncView();
    if (toStudio) ctx.onFireAction("Init");
  }

  /** Mirror the studio's current graph state (trace stepping, graph clicks, new check results). */
  const followStudio = (): void => {
    const shown = studio.take(ctx);
    if (shown === null) return;
    const next = schedFromValues(shown.values);
    if (next === null) return;
    if (!sameSched(next, sim)) {
      if (auto !== null) clearInterval(auto);
      auto = null;
      clearLoopStory();
      sim = next;
    }
    syncView();
  };

  for (const w of WORKERS) {
    springs.set(`${w}x`, STATION_X.idle, true);
    springs.set(`${w}run`, 0, true);
  }
  syncView();
  followStudio();

  return {
    update: (next) => {
      const specChanged = next.spec !== undefined && next.spec !== ctx.spec;
      ctx = mergeCtx(ctx, next);
      if (specChanged) {
        strong = usesStrongFairness(ctx.spec);
        resetSim(false);
      }
      followStudio();
      gate.poll(ctx);
      markTagged(buttons, ctx);
    },
    destroy: () => {
      gate.cancel();
      if (auto !== null) clearInterval(auto);
      auto = null;
      springs.destroy();
      chrome.destroy();
    },
  };
};

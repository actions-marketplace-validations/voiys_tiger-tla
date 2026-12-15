/**
 * Chapter 5 toy: three engineers at a round lab table share three probes.
 *
 * A local JS replica of DiningEngineers' Next relation drives a flat line
 * drawing: chairs around a table, probes that lie on the table between two
 * chairs or sit in an engineer's hand, and a thin arrow from each engineer who
 * holds one probe and waits for a neighbour's. When no step can happen, the
 * arrows are drawn red, the sentence says nobody can move, and the tag says
 * "Violated" (a deadlock). The probe order (starter `First(s) == s` vs fixed
 * lower-ID-first) is read from the spec the studio shows, so applying the fix
 * changes the toy too.
 *
 * Primary: "Everyone grabs a probe". DOM only inside the mount.
 */
import type { BilingualSpec, ToyController, ToyMountContext } from "../../../contracts.ts";
import { createSpringSet, r2, STEP_PACE_MS, svg } from "../engine/motion.ts";
import { createToyChrome } from "./chrome.ts";
import { createReadyGate, createStudioSync, markTagged, mergeCtx, parseFunctionValue, unquote, type TaggedButton } from "./ch05to08-kit.ts";

type EngState = "coding" | "one_probe" | "debugging";
const SEATS = [0, 1, 2] as const;
const FREE = 3;

interface DiningState {
  readonly state: ReadonlyArray<EngState>;
  readonly probe: ReadonlyArray<number>;
}

const initialState = (): DiningState => ({ state: ["coding", "coding", "coding"], probe: [FREE, FREE, FREE] });

/** True when the spec uses the fixed lower-ID-first ordering (line 6). */
export const usesOrderedProbes = (spec: BilingualSpec): boolean =>
  spec.lines.some((line) => line.tla.startsWith("First(s) == IF"));

const makeOrdering = (ordered: boolean) => {
  const first = (s: number): number => {
    const n = (s + 1) % 3;
    return ordered ? (s < n ? s : n) : s;
  };
  const second = (s: number): number => {
    const n = (s + 1) % 3;
    return ordered ? (s < n ? n : s) : n;
  };
  return { first, second };
};

type Kind = "TakeFirst" | "TakeSecond" | "ReleaseBoth";

const enabled = (st: DiningState, kind: Kind, s: number, ord: ReturnType<typeof makeOrdering>): boolean => {
  switch (kind) {
    case "TakeFirst":
      return st.state[s] === "coding" && st.probe[ord.first(s)] === FREE;
    case "TakeSecond":
      return st.state[s] === "one_probe" && st.probe[ord.second(s)] === FREE;
    case "ReleaseBoth":
      return st.state[s] === "debugging";
  }
};

const apply = (st: DiningState, kind: Kind, s: number, ord: ReturnType<typeof makeOrdering>): DiningState => {
  const state = [...st.state];
  const probe = [...st.probe];
  switch (kind) {
    case "TakeFirst":
      probe[ord.first(s)] = s;
      state[s] = "one_probe";
      break;
    case "TakeSecond":
      probe[ord.second(s)] = s;
      state[s] = "debugging";
      break;
    case "ReleaseBoth":
      probe[ord.first(s)] = FREE;
      probe[ord.second(s)] = FREE;
      state[s] = "coding";
      break;
  }
  return { state, probe };
};

const KINDS: ReadonlyArray<Kind> = ["TakeFirst", "TakeSecond", "ReleaseBoth"];

const ENG_STATES: ReadonlyArray<EngState> = ["coding", "one_probe", "debugging"];

/** Reads `state` / `probe` from a studio graph state; null when the spec on screen uses other shapes. */
export const diningFromValues = (values: Readonly<Record<string, string>>): DiningState | null => {
  const stateFn = parseFunctionValue(values.state);
  const probeFn = parseFunctionValue(values.probe);
  const state: Array<EngState> = [];
  const probe: Array<number> = [];
  for (const s of SEATS) {
    const st = unquote(stateFn[String(s)]);
    const pr = Number(probeFn[String(s)]);
    if (!ENG_STATES.includes(st as EngState) || !Number.isInteger(pr) || pr < 0 || pr > FREE) return null;
    state.push(st as EngState);
    probe.push(pr);
  }
  return { state, probe };
};

const sameDining = (a: DiningState, b: DiningState): boolean =>
  SEATS.every((s) => a.state[s] === b.state[s] && a.probe[s] === b.probe[s]);

// Geometry (SVG user units).
const CX = 190;
const CY = 136;
const SEAT_R = 100;
const PROBE_R = 34;
const HAND_R = 66;
const deg = (d: number): number => (d * Math.PI) / 180;
const seatAngle = (s: number): number => -90 + s * 120;
const probeAngle = (p: number): number => seatAngle(p) + 60;
const polar = (r: number, angleDeg: number): readonly [number, number] => [CX + r * Math.cos(deg(angleDeg)), CY + r * Math.sin(deg(angleDeg))];

const probeTarget = (p: number, holder: number): readonly [number, number] => {
  if (holder === FREE) return polar(PROBE_R, probeAngle(p));
  // Probe p sits clockwise (+60°) of seat p and counter-clockwise (-60°) of seat p+1.
  const side = p === holder ? 22 : -22;
  return polar(HAND_R, seatAngle(holder) + side);
};

const STATE_WORD: Readonly<Record<EngState, string>> = { coding: "coding", one_probe: "holds one", debugging: "debugging" };
const HELD: Readonly<Record<EngState, number>> = { coding: 0, one_probe: 1, debugging: 2 };

/** One plain sentence for a state of the dining spec (studio values). */
export const describeDining = (values: Readonly<Record<string, string>>): string => {
  const st = diningFromValues(values);
  if (st === null) return "The table is set.";
  const parts = SEATS.map((s) => {
    const state = st.state[s] ?? "coding";
    return state === "coding" ? `engineer ${s} is coding` : state === "one_probe" ? `engineer ${s} holds one probe` : `engineer ${s} holds both probes and is debugging`;
  });
  return `${parts.join(", ").replace(/^e/, "E")}.`;
};

export const labelDining = (values: Readonly<Record<string, string>>): string => {
  const st = diningFromValues(values);
  return st === null ? "?" : SEATS.map((s) => String(HELD[st.state[s] ?? "coding"])).join(" ");
};

const BUTTON_WORD: Readonly<Record<Kind, string>> = { TakeFirst: "First", TakeSecond: "Second", ReleaseBoth: "Put back" };

export const mountDiningEngineersToy = (host: HTMLElement, initialCtx: ToyMountContext): ToyController => {
  let ctx = initialCtx;
  let ord = makeOrdering(usesOrderedProbes(ctx.spec));
  let sim = initialState();
  const studio = createStudioSync();
  const gate = createReadyGate();
  const timers = new Set<ReturnType<typeof setTimeout>>();

  const chrome = createToyChrome(host, { onHover: (action) => ctx.onHoverAction(action === null ? null : action.replace(/\(.*$/, "")) });
  const stage = svg("svg", {
    viewBox: "79 -9 223 243",
    role: "img",
    "aria-label": "Three engineers on chairs around a round table, with three probes. Each probe lies between two chairs or is in an engineer's hand.",
    preserveAspectRatio: "xMinYMid meet",
  });
  chrome.stage.append(stage);

  stage.append(svg("circle", { class: "k-ground", cx: CX, cy: CY, r: 56 }));
  const arrows = SEATS.map(() => {
    const line = svg("path", { class: "k-line", "data-hidden": "true" });
    const head = svg("path", { class: "k-line", "data-hidden": "true" });
    stage.append(line, head);
    return { line, head };
  });

  const seats = SEATS.map((s) => {
    const [x, y] = polar(SEAT_R, seatAngle(s));
    const word = svg("text", { class: "k-text k-text--muted", x: r2(x), y: r2(y + (s === 0 ? -30 : 42)), "text-anchor": "middle" }, "coding");
    const g = svg(
      "g",
      { transform: `translate(${r2(x)} ${r2(y)})` },
      svg("rect", { class: "k-body", x: -20, y: -20, width: 40, height: 40 }),
      svg("rect", { class: "k-line", x: -14, y: -14, width: 28, height: 28 }),
      svg("text", { class: "k-text", y: 5, "text-anchor": "middle" }, `E${s}`),
    );
    stage.append(g, word);
    return { g, word, x, y };
  });

  const probes = SEATS.map(() => {
    const g = svg("g", {}, svg("path", { class: "k-line", d: "M -12 0 H 8" }), svg("rect", { class: "k-solid", x: 8, y: -3, width: 6, height: 6 }));
    stage.append(g);
    return g;
  });

  // ---- Controls ------------------------------------------------------------
  const buttons: Array<TaggedButton & { readonly kind: Kind; readonly seat: number }> = [];
  chrome.primary("Everyone grabs a probe", () => gate.run(ctx, runEveryoneGrabsFirst));
  for (const s of SEATS) {
    const group = chrome.group(`Engineer ${s}`);
    for (const kind of KINDS) {
      const tag = `${kind}(${s})`;
      const node = chrome.button(BUTTON_WORD[kind], () => {
        gate.cancel();
        clearTimers();
        fire(kind, s);
      }, { group, action: tag, ariaLabel: `${BUTTON_WORD[kind]} (${tag})` });
      buttons.push({ node, tag, kind, seat: s });
    }
  }
  const randomStep = chrome.button("Random step", () => {
    clearTimers();
    const options = buttons.filter((b) => enabled(sim, b.kind, b.seat, ord));
    const pick = options[Math.floor(Math.random() * options.length)];
    if (pick !== undefined) fire(pick.kind, pick.seat);
  }, { place: "after-actors" });
  chrome.button("Reset", () => {
    gate.cancel();
    resetSim(true);
  });

  const springs = createSpringSet((get) => {
    SEATS.forEach((p) => probes[p]?.setAttribute("transform", `translate(${r2(get(`p${p}x`))} ${r2(get(`p${p}y`))})`));
  });

  const enabledCount = (): number => buttons.filter((b) => enabled(sim, b.kind, b.seat, ord)).length;

  const syncTargets = (): void => {
    for (const p of SEATS) {
      const [x, y] = probeTarget(p, sim.probe[p] ?? FREE);
      springs.set(`p${p}x`, x);
      springs.set(`p${p}y`, y);
    }
    const stuck = enabledCount() === 0;
    for (const s of SEATS) {
      const seat = seats[s];
      const st = sim.state[s] ?? "coding";
      if (seat !== undefined) seat.word.textContent = STATE_WORD[st];
      // Waiting: engineer s holds one probe and its second probe is in someone else's hand.
      const holder = sim.probe[ord.second(s)] ?? FREE;
      const waiting = st === "one_probe" && holder !== FREE && holder !== s;
      const arrow = arrows[s];
      const from = seats[s];
      const to = seats[holder];
      if (arrow === undefined) continue;
      arrow.line.dataset.hidden = waiting ? "false" : "true";
      arrow.head.dataset.hidden = waiting ? "false" : "true";
      if (waiting && from !== undefined && to !== undefined) {
        const mx = CX + ((from.x + to.x) / 2 - CX) * 0.2;
        const my = CY + ((from.y + to.y) / 2 - CY) * 0.2;
        const shrink = (ax: number, ay: number, bx: number, by: number): readonly [number, number] => {
          const len = Math.hypot(bx - ax, by - ay) || 1;
          return [bx - ((bx - ax) / len) * 30, by - ((by - ay) / len) * 30];
        };
        const [sx, sy] = shrink(to.x, to.y, from.x, from.y);
        const [ex, ey] = shrink(from.x, from.y, to.x, to.y);
        arrow.line.setAttribute("d", `M ${r2(sx)} ${r2(sy)} Q ${r2(mx)} ${r2(my)} ${r2(ex)} ${r2(ey)}`);
        const ang = Math.atan2(ey - my, ex - mx);
        const wing = (a: number): string => `${r2(ex - Math.cos(ang + a) * 9)} ${r2(ey - Math.sin(ang + a) * 9)}`;
        arrow.head.setAttribute("d", `M ${wing(0.45)} L ${r2(ex)} ${r2(ey)} L ${wing(-0.45)}`);
        const cls = stuck ? "k-bad-line" : "k-line";
        arrow.line.setAttribute("class", cls);
        arrow.head.setAttribute("class", cls);
      }
    }
    for (const button of buttons) button.node.disabled = !enabled(sim, button.kind, button.seat, ord);
    randomStep.disabled = stuck;
    const order = ord.first(2) === 0 ? "Engineer 2 reaches for probe 0 first, so the circle can never close." : "Every engineer reaches for the probe on the same side first.";
    chrome.say(
      stuck
        ? "Every engineer holds one probe and waits for the next one. Nobody can move: that is a deadlock."
        : `${describeDining({ state: `(${SEATS.map((s) => `${s} :> "${sim.state[s]}"`).join(" @@ ")})`, probe: `(${SEATS.map((s) => `${s} :> ${sim.probe[s]}`).join(" @@ ")})` })} ${order}`,
      stuck ? "violated" : null,
    );
    chrome.readout([
      ["state", `<<${SEATS.map((s) => `"${sim.state[s]}"`).join(", ")}>>`],
      ["probe", `<<${SEATS.map((s) => String(sim.probe[s])).join(", ")}>>`],
    ]);
    markTagged(buttons, ctx);
  };

  function fire(kind: Kind, s: number): void {
    if (!enabled(sim, kind, s, ord)) return;
    sim = apply(sim, kind, s, ord);
    syncTargets();
    ctx.onFireAction(`${kind}(${s})`);
  }

  const clearTimers = (): void => {
    for (const timer of timers) clearTimeout(timer);
    timers.clear();
  };

  function runEveryoneGrabsFirst(): void {
    resetSim(true);
    SEATS.forEach((s, i) => {
      const timer = setTimeout(() => {
        timers.delete(timer);
        if (enabled(sim, "TakeFirst", s, ord)) fire("TakeFirst", s);
      }, (i + 1) * STEP_PACE_MS);
      timers.add(timer);
    });
  }

  /** Back to Init; `toStudio` also moves the studio there (Reset and demo replays, not spec swaps). */
  function resetSim(toStudio: boolean): void {
    clearTimers();
    sim = initialState();
    syncTargets();
    if (toStudio) ctx.onFireAction("Init");
  }

  /** Mirror the studio's current graph state (trace stepping, graph clicks, new check results). */
  const followStudio = (): void => {
    const shown = studio.take(ctx);
    if (shown === null) return;
    const next = diningFromValues(shown.values);
    if (next === null) return;
    if (!sameDining(next, sim)) {
      clearTimers();
      sim = next;
    }
    syncTargets();
  };

  for (const p of SEATS) {
    const [x, y] = probeTarget(p, FREE);
    springs.set(`p${p}x`, x, true);
    springs.set(`p${p}y`, y, true);
  }
  syncTargets();
  followStudio();

  return {
    update: (next) => {
      const specChanged = next.spec !== undefined && next.spec !== ctx.spec;
      ctx = mergeCtx(ctx, next);
      if (specChanged) {
        ord = makeOrdering(usesOrderedProbes(ctx.spec));
        resetSim(false);
      }
      followStudio();
      gate.poll(ctx);
      markTagged(buttons, ctx);
    },
    destroy: () => {
      gate.cancel();
      clearTimers();
      springs.destroy();
      chrome.destroy();
    },
  };
};

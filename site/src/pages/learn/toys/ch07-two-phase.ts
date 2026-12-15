/**
 * Chapter 7 toy: two-phase commit. A coordinator above three resource
 * managers (rm1, rm2, rm3), with the message bag between them: every message
 * ever sent stays in the bag as an envelope (it can arrive late, out of order
 * or never). A local JS replica of TwoPhaseCommit's Next relation runs the
 * steps; CrashAbort is the spec's own fault step. When one resource manager
 * has committed while another aborted, a red break is drawn between them and
 * the sentence says the rule Consistent is broken. The Commit guard (any
 * prepared vs every one prepared) is read from the spec the studio shows.
 *
 * Primary: "Replay the split". DOM only inside the mount.
 */
import type { BilingualSpec, ToyController, ToyMountContext } from "../../../contracts.ts";
import { createSpringSet, r2, STEP_PACE_MS, svg } from "../engine/motion.ts";
import { outgoingEdges, stateValues } from "../engine/spec.ts";
import { createToyChrome } from "./chrome.ts";
import { createReadyGate, createStudioSync, markTagged, mergeCtx, parseFunctionValue, parseSetValue, unquote, type TaggedButton } from "./ch05to08-kit.ts";

type Rm = "rm1" | "rm2" | "rm3";
type RmState = "working" | "prepared" | "committed" | "aborted";
type TmState = "init" | "committed" | "aborted";
type Msg = `prepared:${Rm}` | "commit" | "abort";

const RMS: ReadonlyArray<Rm> = ["rm1", "rm2", "rm3"];
type RmKind = "Prepare" | "CrashAbort" | "ReceivePrepared" | "ReceiveDecision";
const RM_KINDS: ReadonlyArray<RmKind> = ["Prepare", "CrashAbort", "ReceivePrepared", "ReceiveDecision"];
type TmKind = "Commit" | "Abort";

interface TpcState {
  readonly rmState: Readonly<Record<Rm, RmState>>;
  readonly tmState: TmState;
  readonly prepared: ReadonlySet<Rm>;
  /** Insertion-ordered so envelopes keep their bag slot. */
  readonly msgs: ReadonlyArray<Msg>;
}

const initialState = (): TpcState => ({
  rmState: { rm1: "working", rm2: "working", rm3: "working" },
  tmState: "init",
  prepared: new Set(),
  msgs: [],
});

/** True when line 30 waits for every RM (the fixed spec). */
export const commitWaitsForAll = (spec: BilingualSpec): boolean =>
  spec.lines.some((line) => line.actionTag === "Commit" && /prepared\s*=\s*RMs/.test(line.tla));

const has = (st: TpcState, m: Msg): boolean => st.msgs.includes(m);
const addMsg = (msgs: ReadonlyArray<Msg>, m: Msg): ReadonlyArray<Msg> => (msgs.includes(m) ? msgs : [...msgs, m]);

const rmEnabled = (st: TpcState, kind: RmKind, r: Rm): boolean => {
  switch (kind) {
    case "Prepare":
    case "CrashAbort":
      return st.rmState[r] === "working";
    case "ReceivePrepared":
      return st.tmState === "init" && has(st, `prepared:${r}`);
    case "ReceiveDecision":
      return has(st, "commit") || (has(st, "abort") && st.rmState[r] !== "committed");
  }
};

const tmEnabled = (st: TpcState, kind: TmKind, waitAll: boolean): boolean => {
  if (st.tmState !== "init") return false;
  if (kind === "Abort") return true;
  return waitAll ? RMS.every((r) => st.prepared.has(r)) : st.prepared.size > 0;
};

const rmApply = (st: TpcState, kind: RmKind, r: Rm): TpcState => {
  switch (kind) {
    case "Prepare":
      return { ...st, rmState: { ...st.rmState, [r]: "prepared" }, msgs: addMsg(st.msgs, `prepared:${r}`) };
    case "CrashAbort":
      return { ...st, rmState: { ...st.rmState, [r]: "aborted" } };
    case "ReceivePrepared": {
      const prepared = new Set(st.prepared);
      prepared.add(r);
      return { ...st, prepared };
    }
    case "ReceiveDecision": {
      // Either disjunct may fire; prefer the commit branch when both are enabled (the checker explores both).
      const next: RmState = has(st, "commit") ? "committed" : "aborted";
      return { ...st, rmState: { ...st.rmState, [r]: next } };
    }
  }
};

const tmApply = (st: TpcState, kind: TmKind): TpcState =>
  kind === "Commit"
    ? { ...st, tmState: "committed", msgs: addMsg(st.msgs, "commit") }
    : { ...st, tmState: "aborted", msgs: addMsg(st.msgs, "abort") };

const RM_STATES: ReadonlyArray<RmState> = ["working", "prepared", "committed", "aborted"];
const TM_STATES: ReadonlyArray<TmState> = ["init", "committed", "aborted"];
const isRm = (value: string): value is Rm => (RMS as ReadonlyArray<string>).includes(value);

/** One `msgs` record (`[type |-> "prepared", rm |-> "rm1"]`) as a toy message; null when unknown. */
const msgFromRecord = (text: string): Msg | null => {
  const rec = parseFunctionValue(text);
  const type = unquote(rec.type);
  if (type === "commit" || type === "abort") return type;
  const rm = unquote(rec.rm);
  return type === "prepared" && isRm(rm) ? `prepared:${rm}` : null;
};

/**
 * Reads the four variables from a studio graph state; null when the spec on
 * screen uses other shapes. `order` keeps already-visible envelopes in their
 * bag slot and appends new ones (TLA+ prints sets sorted, not in send order).
 */
export const tpcFromValues = (values: Readonly<Record<string, string>>, order: ReadonlyArray<Msg>): TpcState | null => {
  const rmFn = parseFunctionValue(values.rmState);
  const rmState: Partial<Record<Rm, RmState>> = {};
  for (const r of RMS) {
    const st = unquote(rmFn[r]) as RmState;
    if (!RM_STATES.includes(st)) return null;
    rmState[r] = st;
  }
  const tmState = unquote(values.tmState) as TmState;
  if (!TM_STATES.includes(tmState)) return null;
  const preparedRaw = parseSetValue(values.prepared);
  const msgsRaw = parseSetValue(values.msgs);
  if (preparedRaw === null || msgsRaw === null) return null;
  const prepared = new Set<Rm>();
  for (const item of preparedRaw) {
    const r = unquote(item);
    if (!isRm(r)) return null;
    prepared.add(r);
  }
  const seen: Array<Msg> = [];
  for (const item of msgsRaw) {
    const m = msgFromRecord(item);
    if (m === null) return null;
    seen.push(m);
  }
  const msgs = [...order.filter((m) => seen.includes(m)), ...seen.filter((m) => !order.includes(m))];
  return { rmState: rmState as Record<Rm, RmState>, tmState, prepared, msgs };
};

const sameTpc = (a: TpcState, b: TpcState): boolean =>
  a.tmState === b.tmState &&
  RMS.every((r) => a.rmState[r] === b.rmState[r] && a.prepared.has(r) === b.prepared.has(r)) &&
  a.msgs.length === b.msgs.length &&
  a.msgs.every((m) => b.msgs.includes(m));

/** Consistent == \A r1, r2 \in RMs : ~(rmState[r1] = "committed" /\ rmState[r2] = "aborted") */
const splitBrain = (st: TpcState): readonly [Rm, Rm] | null => {
  const c = RMS.find((r) => st.rmState[r] === "committed");
  const a = RMS.find((r) => st.rmState[r] === "aborted");
  return c !== undefined && a !== undefined ? [c, a] : null;
};

// Geometry
const COORD = { x: 190, y: 40 } as const;
const RM_POS: Readonly<Record<Rm, { x: number; y: number }>> = {
  rm1: { x: 66, y: 212 },
  rm2: { x: 190, y: 212 },
  rm3: { x: 314, y: 212 },
};
const BAG = { x: 20, y: 100, w: 340, h: 56 } as const;
const slotX = (i: number): number => BAG.x + 40 + i * 64;
const SLOT_Y = BAG.y + BAG.h / 2;

const MSG_SHORT = (m: Msg): string => (m === "commit" ? "commit" : m === "abort" ? "abort" : `ok ${m.slice(9)}`);

/** The split-brain order from the prediction checkpoint (ch05to08.test.ts checks it on the real graph). */
export const SPLIT_BRAIN_SCRIPT: ReadonlyArray<{ readonly rm?: Rm; readonly kind: RmKind | TmKind }> = [
  { rm: "rm1", kind: "Prepare" },
  { rm: "rm1", kind: "ReceivePrepared" },
  { rm: "rm2", kind: "CrashAbort" },
  { kind: "Commit" },
  { rm: "rm1", kind: "ReceiveDecision" },
];

const BUTTON_WORD: Readonly<Record<RmKind, string>> = {
  Prepare: "Prepare",
  CrashAbort: "Crash and abort",
  ReceivePrepared: "Coordinator reads its ok",
  ReceiveDecision: "Read the decision",
};

/** One plain sentence for a state of the two-phase commit spec (studio values). */
export const describeTwoPhase = (values: Readonly<Record<string, string>>): string => {
  const st = tpcFromValues(values, []);
  if (st === null) return "Every resource manager is working.";
  const split = splitBrain(st);
  const rms = RMS.map((r) => `${r} ${st.rmState[r]}`).join(", ");
  const tm = st.tmState === "init" ? "The coordinator has not decided" : `The coordinator decided to ${st.tmState === "committed" ? "commit" : "abort"}`;
  return split !== null ? `${split[0]} committed while ${split[1]} aborted. ${tm}; ${rms}.` : `${tm}; ${rms}.`;
};

export const labelTwoPhase = (values: Readonly<Record<string, string>>): string => {
  const st = tpcFromValues(values, []);
  const short = (s: RmState): string => ({ working: "w", prepared: "p", committed: "C", aborted: "A" })[s];
  return st === null ? "?" : `${st.tmState === "init" ? "–" : st.tmState === "committed" ? "C" : "A"} | ${RMS.map((r) => short(st.rmState[r])).join("")}`;
};

/** An envelope with a flap, centred on 0,0. */
const envelope = (): SVGGElement => {
  const label = svg("text", { class: "k-text", y: 24, "text-anchor": "middle", style: "font-size:12px" });
  return svg("g", {}, svg("rect", { class: "k-body", x: -18, y: -12, width: 36, height: 24 }), svg("path", { class: "k-thin", d: "M -18 -12 L 0 2 L 18 -12" }), label);
};

export const mountTwoPhaseCommitToy = (host: HTMLElement, initialCtx: ToyMountContext): ToyController => {
  let ctx = initialCtx;
  let waitAll = commitWaitsForAll(ctx.spec);
  let sim = initialState();
  const studio = createStudioSync();
  const gate = createReadyGate();
  const timers = new Set<ReturnType<typeof setTimeout>>();
  let blockedNote = "";

  const chrome = createToyChrome(host, { onHover: (action) => ctx.onHoverAction(action === null ? null : action.replace(/\(.*$/, "")) });
  const stage = svg("svg", {
    viewBox: "0 0 380 272",
    role: "img",
    "aria-label": "A coordinator above three resource managers, rm1, rm2 and rm3, with a bag between them that keeps every message sent.",
    preserveAspectRatio: "xMidYMid meet",
  });
  chrome.stage.append(stage);

  for (const r of RMS) stage.append(svg("path", { class: "k-soft", d: `M ${COORD.x} ${COORD.y + 26} L ${RM_POS[r].x} ${RM_POS[r].y - 26}` }));
  stage.append(
    svg("rect", { class: "k-ground", x: BAG.x, y: BAG.y, width: BAG.w, height: BAG.h }),
    svg("text", { class: "k-text k-text--muted", x: BAG.x + 4, y: BAG.y - 8 }, "messages sent"),
    svg("rect", { class: "k-body", x: COORD.x - 110, y: COORD.y - 26, width: 220, height: 52 }),
    svg("text", { class: "k-text", x: COORD.x, y: COORD.y - 6, "text-anchor": "middle" }, "coordinator"),
  );
  const coordState = svg("text", { class: "k-text k-text--muted", x: COORD.x, y: COORD.y + 14, "text-anchor": "middle" });
  stage.append(coordState);

  const rmNodes = RMS.map((r) => {
    const state = svg("text", { class: "k-text k-text--muted", x: RM_POS[r].x, y: RM_POS[r].y + 14, "text-anchor": "middle" });
    stage.append(
      svg("rect", { class: "k-body", x: RM_POS[r].x - 52, y: RM_POS[r].y - 26, width: 104, height: 52 }),
      svg("text", { class: "k-text", x: RM_POS[r].x, y: RM_POS[r].y - 6, "text-anchor": "middle" }, r),
      state,
    );
    return { r, state };
  });
  const fracture = svg("polyline", { class: "k-bad-line", "data-hidden": "true" });
  stage.append(fracture);

  const envelopeLayer = svg("g", {});
  stage.append(envelopeLayer);
  const envelopes = new Map<Msg, SVGGElement>();

  // ---- Controls ------------------------------------------------------------
  const rmButtons: Array<TaggedButton & { readonly kind: RmKind; readonly r: Rm }> = [];
  const tmButtons: Array<TaggedButton & { readonly kind: TmKind }> = [];
  chrome.primary("Replay the split", () => gate.run(ctx, runSplitBrain));
  const coordGroup = chrome.group("Coordinator");
  for (const kind of ["Commit", "Abort"] as const) {
    const node = chrome.button(kind, () => {
      gate.cancel();
      clearTimers();
      fireTm(kind);
    }, { group: coordGroup, action: kind });
    tmButtons.push({ node, tag: kind, kind });
  }
  for (const r of RMS) {
    const group = chrome.group(r);
    for (const kind of RM_KINDS) {
      const tag = `${kind}("${r}")`;
      const node = chrome.button(BUTTON_WORD[kind], () => {
        gate.cancel();
        clearTimers();
        fireRm(kind, r);
      }, { group, action: tag, ariaLabel: `${BUTTON_WORD[kind]} (${tag})` });
      rmButtons.push({ node, tag, kind, r });
    }
  }
  chrome.button("Reset", () => {
    gate.cancel();
    resetSim(true);
  });

  const springs = createSpringSet((get) => {
    for (const [m, node] of envelopes) node.setAttribute("transform", `translate(${r2(get(`env:${m}:x`))} ${r2(get(`env:${m}:y`))})`);
  });

  const placeEnvelope = (m: Msg, from: { x: number; y: number } | null): void => {
    const i = sim.msgs.indexOf(m);
    let node = envelopes.get(m);
    if (node === undefined) {
      node = envelope();
      const label = node.querySelector("text");
      if (label !== null) label.textContent = MSG_SHORT(m);
      envelopeLayer.append(node);
      envelopes.set(m, node);
      springs.set(`env:${m}:x`, from?.x ?? slotX(i), true);
      springs.set(`env:${m}:y`, from?.y ?? SLOT_Y, true);
    }
    springs.set(`env:${m}:x`, slotX(i));
    springs.set(`env:${m}:y`, SLOT_Y - 6);
  };

  const syncView = (): void => {
    coordState.textContent = `${sim.tmState} · heard ${sim.prepared.size} ok`;
    for (const node of rmNodes) node.state.textContent = sim.rmState[node.r];
    for (const [m, node] of envelopes) {
      if (sim.msgs.includes(m)) continue;
      node.remove();
      envelopes.delete(m);
    }
    for (const m of sim.msgs) placeEnvelope(m, null);
    const split = splitBrain(sim);
    fracture.dataset.hidden = split === null ? "true" : "false";
    if (split !== null) {
      const a = RM_POS[split[0]];
      const b = RM_POS[split[1]];
      const pts: Array<string> = [];
      for (let i = 0; i <= 6; i += 1) pts.push(`${r2(a.x + ((b.x - a.x) * i) / 6)},${r2(a.y + 34 + (i % 2 === 0 ? 0 : 8))}`);
      fracture.setAttribute("points", pts.join(" "));
    }
    for (const b of rmButtons) b.node.disabled = !rmEnabled(sim, b.kind, b.r);
    for (const b of tmButtons) b.node.disabled = !tmEnabled(sim, b.kind, waitAll);
    const guard = waitAll ? "The coordinator commits only when every resource manager has said ok." : "The coordinator commits as soon as one resource manager has said ok.";
    const plain = describeTwoPhase({
      rmState: `[${RMS.map((r) => `${r} |-> "${sim.rmState[r]}"`).join(", ")}]`,
      tmState: `"${sim.tmState}"`,
      prepared: `{${[...sim.prepared].map((r) => `"${r}"`).join(", ")}}`,
      msgs: "{}",
    });
    chrome.say(
      split !== null ? `${split[0]} committed while ${split[1]} aborted, so the rule Consistent is broken.` : blockedNote !== "" ? blockedNote : `${plain} ${guard}`,
      split !== null ? "violated" : null,
    );
    chrome.readout([
      ["tmState", `"${sim.tmState}"`],
      ["rmState", `[${RMS.map((r) => `${r} |-> "${sim.rmState[r]}"`).join(", ")}]`],
      ["prepared", `{${[...sim.prepared].sort().map((r) => `"${r}"`).join(", ")}}`],
    ]);
    markTagged([...rmButtons, ...tmButtons], ctx);
  };

  function fireRm(kind: RmKind, r: Rm): boolean {
    if (!rmEnabled(sim, kind, r)) return false;
    blockedNote = "";
    sim = rmApply(sim, kind, r);
    if (kind === "Prepare") placeEnvelope(`prepared:${r}`, { x: RM_POS[r].x, y: RM_POS[r].y });
    syncView();
    if (kind === "ReceiveDecision") sendReceiveDecision();
    else ctx.onFireAction(`${kind}("${r}")`);
    return true;
  }

  function fireTm(kind: TmKind): boolean {
    if (!tmEnabled(sim, kind, waitAll)) {
      if (kind === "Commit" && waitAll) {
        blockedNote = `Commit has to wait: only ${sim.prepared.size} of 3 resource managers have said ok.`;
        syncView();
      }
      return false;
    }
    blockedNote = "";
    sim = tmApply(sim, kind);
    placeEnvelope(kind === "Commit" ? "commit" : "abort", COORD);
    syncView();
    ctx.onFireAction(kind);
    return true;
  }

  /**
   * tiger-tla labels every ReceiveDecision(r) edge plain "ReceiveDecision" (no
   * argument), and the studio fires the first enabled one. When that first edge
   * is not the RM that was clicked, jump the studio to the exact successor
   * instead so toy and studio stay on the same state.
   */
  function sendReceiveDecision(): void {
    const edges = outgoingEdges(ctx.wasmResult, ctx.activeStep).filter((edge) => edge.action === "ReceiveDecision");
    const exact = edges.find((edge) => {
      const st = tpcFromValues(stateValues(ctx.wasmResult, edge.to), sim.msgs);
      return st !== null && sameTpc(st, sim);
    });
    if (exact === undefined || exact === edges[0]) ctx.onFireAction("ReceiveDecision");
    else ctx.onSelectStep(exact.to);
  }

  const clearTimers = (): void => {
    for (const timer of timers) clearTimeout(timer);
    timers.clear();
  };

  function runSplitBrain(): void {
    resetSim(true);
    SPLIT_BRAIN_SCRIPT.forEach((step, i) => {
      const timer = setTimeout(() => {
        timers.delete(timer);
        const ok = step.kind === "Commit" || step.kind === "Abort" ? fireTm(step.kind) : step.rm !== undefined && fireRm(step.kind, step.rm);
        if (!ok) clearTimers();
      }, (i + 1) * STEP_PACE_MS);
      timers.add(timer);
    });
  }

  /** Back to Init; `toStudio` also moves the studio there (Reset and replays, not spec swaps). */
  function resetSim(toStudio: boolean): void {
    clearTimers();
    sim = initialState();
    blockedNote = "";
    for (const node of envelopes.values()) node.remove();
    envelopes.clear();
    syncView();
    if (toStudio) ctx.onFireAction("Init");
  }

  /** Mirror the studio's current graph state (trace stepping, graph clicks, new check results). */
  const followStudio = (): void => {
    const shown = studio.take(ctx);
    if (shown === null) return;
    const next = tpcFromValues(shown.values, sim.msgs);
    if (next === null) return;
    if (!sameTpc(next, sim)) {
      clearTimers();
      blockedNote = "";
      sim = next;
    }
    syncView();
  };

  syncView();
  followStudio();

  return {
    update: (next) => {
      const specChanged = next.spec !== undefined && next.spec !== ctx.spec;
      ctx = mergeCtx(ctx, next);
      if (specChanged) {
        waitAll = commitWaitsForAll(ctx.spec);
        resetSim(false);
      }
      followStudio();
      gate.poll(ctx);
      markTagged([...rmButtons, ...tmButtons], ctx);
    },
    destroy: () => {
      gate.cancel();
      clearTimers();
      springs.destroy();
      chrome.destroy();
    },
  };
};

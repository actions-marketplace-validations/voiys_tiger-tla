/**
 * Chapter studio controller (client only; module scope is DOM-free).
 *
 * One `LearnStudio` per chapter visit owns the live state that the toy, the
 * spec, the state graph and the challenge share, so every part stays in sync
 * without talking to the others:
 *
 *   buffer (TLA+) --check--> WasmCheckResult --> walk (graph path) + cursor
 *   toy / spec row / graph node --fire / select--> walk grows or jumps
 *   hover anywhere --> highlightedAction --> spec rows + graph edges + toy buttons
 *
 * The checker is NOT loaded on first paint. The page shows the toy at its
 * starting state, the spec and the prose; the first time the reader presses
 * anything in the studio (`ensureChecked`), the checker loads and
 * checks the starter spec. A step pressed before the result is in waits in a
 * queue and is applied when it arrives.
 *
 * Four parts mount into four hosts the page renders (index.ts): `toy`,
 * `spec`, `graph` and `challenge`; they may attach in any order.
 */
import { mountBilingualSpec, type BilingualSpecHandle } from "../../../components/BilingualSpec.ts";
import type { BilingualSpec, LearnChapterDef, SpecMode, ToyController, ToyMountContext, WasmCheckResult, WasmClient } from "../../../contracts.ts";
import { TOYS, type ToyDef } from "../toys/registry.ts";
import { CHALLENGE_IDLE_SENTENCE, GRAPH_HEADING_ID, GRAPH_IDLE_SENTENCE, challengePartHtml, editorRows, graphIdBase, graphPartHtml, specIdBase } from "../studioTrees.ts";
import { inlineHtml } from "../inline.ts";
import { CHECK_EVENT } from "../toys/chrome.ts";
import { mountStateGraph, type StateGraphHandle } from "./graph.ts";
import { STEP_PACE_MS, html, prefersReducedMotion } from "./motion.ts";
import { outgoingEdges, parseStateText, specTla } from "./spec.ts";
import { changedVariables, findEdge, initialWalk, pathToState, type WalkStep } from "./trace.ts";

const VIOLATION_STATUSES = new Set(["invariant", "deadlock", "property", "action_property", "assertion"]);

export interface StudioCallbacks {
  /** The challenge verified (`challenge.verify(...).passed`): persist Done. */
  readonly onPassed: (slug: string) => void;
  /** Whether the chapter was already passed. */
  readonly isPassed: (slug: string) => boolean;
}

export type StudioPart = "toy" | "spec" | "graph" | "challenge";

type Phase = "idle" | "loading" | "checking" | "ready" | "failed";

export interface StudioState {
  readonly chapter: LearnChapterDef;
  readonly buffer: string;
  readonly synced: BilingualSpec | null;
  readonly lastSynced: BilingualSpec;
  readonly stale: boolean;
  readonly mode: SpecMode;
  readonly phase: Phase;
  readonly result: WasmCheckResult | null;
  readonly checkError: string | null;
  readonly verdict: { readonly passed: boolean; readonly feedback: string } | null;
  readonly passed: boolean;
  readonly walk: ReadonlyArray<WalkStep>;
  readonly cursor: number;
  readonly currentState: number;
  readonly activeAction: string | null;
  readonly changedVars: ReadonlyArray<string>;
  /** Broken rule to mark in the spec (once the reader reached it, or asked with Check). */
  readonly violatedName: string | null;
  readonly atViolation: boolean;
  /** Counterexample end state of the latest check. */
  readonly violatedState: number | null;
  readonly hoverAction: string | null;
  readonly flash: { readonly action: string } | null;
  readonly playing: boolean;
  readonly isFixApplied: boolean;
}

export class LearnStudio {
  readonly chapter: LearnChapterDef;
  readonly toyDef: ToyDef;
  private readonly wasm: WasmClient;
  private readonly callbacks: StudioCallbacks;
  private readonly starterTla: string;
  private readonly fixedTla: string;

  private buffer: string;
  private lastSynced: BilingualSpec;
  private mode: SpecMode = "en";

  private phase: Phase = "idle";
  private started = false;
  private result: WasmCheckResult | null = null;
  private checkError: string | null = null;
  private checkSeq = 0;
  private verdict: { readonly passed: boolean; readonly feedback: string } | null = null;
  /** Steps pressed before the first result: applied in order when it arrives. */
  private queue: Array<string> = [];

  private walk: ReadonlyArray<WalkStep> = [];
  private cursor = 0;
  private violation: { readonly state: number | null; readonly name: string | null } | null = null;
  private violationRevealed = false;
  private hoverAction: string | null = null;
  private flash: { readonly action: string } | null = null;
  private playing = false;
  private playTimer: ReturnType<typeof setTimeout> | undefined;

  private toy: { readonly host: HTMLElement; readonly controller: ToyController } | null = null;
  private specView: SpecView | null = null;
  private graphView: GraphView | null = null;
  private challengeView: ChallengeView | null = null;
  private readonly intentHosts = new Map<HTMLElement, () => void>();
  private offToyCheck: (() => void) | null = null;
  private destroyed = false;

  constructor(chapter: LearnChapterDef, wasm: WasmClient, callbacks: StudioCallbacks) {
    this.chapter = chapter;
    this.toyDef = TOYS[chapter.slug];
    this.wasm = wasm;
    this.callbacks = callbacks;
    this.starterTla = specTla(chapter.starterSpec);
    this.fixedTla = specTla(chapter.fixedSpec);
    this.buffer = this.starterTla;
    this.lastSynced = chapter.starterSpec;
  }

  // --------------------------------------------------------------------------
  // Parts
  // --------------------------------------------------------------------------

  attach(part: StudioPart, host: HTMLElement): void {
    this.detach(part);
    this.watchIntent(host);
    switch (part) {
      case "toy": {
        const onCheck = (): void => this.checkFromExample();
        host.addEventListener(CHECK_EVENT, onCheck);
        this.offToyCheck = () => host.removeEventListener(CHECK_EVENT, onCheck);
        try {
          this.toy = { host, controller: this.toyDef.mount(host, this.toyContext()) };
        } catch (error) {
          console.error(`[tiger-tla learn] ${this.chapter.slug} toy failed to mount:`, error);
          host.replaceChildren(html("p", { class: "learn-error", role: "alert" }, `The example failed to start: ${error instanceof Error ? error.message : String(error)}`));
        }
        break;
      }
      case "spec":
        this.specView = new SpecView(host, this);
        break;
      case "graph":
        this.graphView = new GraphView(host, this);
        break;
      case "challenge":
        this.challengeView = new ChallengeView(host, this);
        break;
    }
    this.render();
  }

  detach(part: StudioPart): void {
    switch (part) {
      case "toy": {
        this.offToyCheck?.();
        this.offToyCheck = null;
        const toy = this.toy;
        this.toy = null;
        if (toy === null) return;
        this.unwatchIntent(toy.host);
        try {
          toy.controller.destroy();
        } catch (error) {
          console.error(`[tiger-tla learn] ${this.chapter.slug} toy destroy() threw:`, error);
        }
        toy.host.replaceChildren();
        return;
      }
      case "spec":
        if (this.specView !== null) this.unwatchIntent(this.specView.host);
        this.specView?.destroy();
        this.specView = null;
        return;
      case "graph":
        if (this.graphView !== null) this.unwatchIntent(this.graphView.host);
        this.graphView?.destroy();
        this.graphView = null;
        return;
      case "challenge":
        if (this.challengeView !== null) this.unwatchIntent(this.challengeView.host);
        this.challengeView?.destroy();
        this.challengeView = null;
        return;
    }
  }

  get attachedParts(): number {
    return [this.toy, this.specView, this.graphView, this.challengeView].filter((part) => part !== null).length;
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.stopPlaying();
    for (const part of ["toy", "spec", "graph", "challenge"] as const) this.detach(part);
    for (const [host, off] of this.intentHosts) {
      off();
      this.intentHosts.delete(host);
    }
  }

  /**
   * A press inside a part means the reader is about to need the checker: start loading on
   * pointerdown, ahead of the click. Focus alone does not load it (tabbing past the studio costs
   * nothing); a key press on a button arrives as a click and loads it through the command.
   */
  private watchIntent(host: HTMLElement): void {
    if (this.intentHosts.has(host)) return;
    const onIntent = (): void => this.ensureChecked();
    host.addEventListener("pointerdown", onIntent);
    this.intentHosts.set(host, () => host.removeEventListener("pointerdown", onIntent));
  }

  private unwatchIntent(host: HTMLElement): void {
    this.intentHosts.get(host)?.();
    this.intentHosts.delete(host);
  }

  // --------------------------------------------------------------------------
  // Read model
  // --------------------------------------------------------------------------

  get state(): StudioState {
    const synced = this.syncedSpec();
    const step = this.walk[this.cursor];
    const prev = this.walk[this.cursor - 1];
    const violatedState = this.violation?.state ?? null;
    const atViolation = violatedState !== null && step?.state === violatedState;
    if (atViolation) this.violationRevealed = true;
    return {
      chapter: this.chapter,
      buffer: this.buffer,
      synced,
      lastSynced: this.lastSynced,
      stale: synced === null,
      mode: this.mode,
      phase: this.phase,
      result: this.result,
      checkError: this.checkError,
      verdict: this.verdict,
      passed: this.callbacks.isPassed(this.chapter.slug),
      walk: this.walk,
      cursor: this.cursor,
      currentState: step?.state ?? -1,
      activeAction: step?.action ?? null,
      changedVars: step === undefined ? [] : changedVariables(this.result, prev?.state ?? null, step.state),
      violatedName: this.violationRevealed ? (this.violation?.name ?? null) : null,
      atViolation,
      violatedState,
      hoverAction: this.hoverAction,
      flash: this.flash,
      playing: this.playing,
      isFixApplied: this.buffer === this.fixedTla,
    };
  }

  // --------------------------------------------------------------------------
  // Commands
  // --------------------------------------------------------------------------

  /** The first time the reader works with the studio (the checker starts loading). */
  private begin(): void {
    this.started = true;
  }

  /** Loads the checker and checks the starter spec, once. */
  ensureChecked(): void {
    if (this.started || this.destroyed) return;
    this.begin();
    void this.runCheck("auto");
  }

  setMode(mode: SpecMode): void {
    this.mode = mode;
  }

  editBuffer(text: string): void {
    if (text === this.buffer) return;
    this.buffer = text;
    const synced = this.syncedSpec();
    if (synced !== null) this.lastSynced = synced;
    this.render();
  }

  applyFix(): void {
    this.begin();
    this.buffer = this.fixedTla;
    this.lastSynced = this.chapter.fixedSpec;
    void this.runCheck("user");
  }

  reset(): void {
    this.begin();
    this.buffer = this.starterTla;
    this.lastSynced = this.chapter.starterSpec;
    this.verdict = null;
    void this.runCheck("auto");
  }

  check(): void {
    this.begin();
    void this.runCheck("user");
  }

  /**
   * The example's Check: runs the check and takes the reader to the verdict, focus on the graph
   * cell's heading (the verdict line is right under it and announces the result when it is in).
   */
  checkFromExample(): void {
    this.check();
    const heading = typeof document === "undefined" ? null : document.getElementById(GRAPH_HEADING_ID);
    if (heading === null) throw new Error(`[tiger-tla learn] ${this.chapter.slug}: no #${GRAPH_HEADING_ID} to take the reader to`);
    if (!heading.hasAttribute("tabindex")) heading.setAttribute("tabindex", "-1");
    heading.focus({ preventScroll: true });
    heading.scrollIntoView({ block: "start", behavior: prefersReducedMotion() ? "auto" : "smooth" });
  }

  hover(action: string | null): void {
    if (action === this.hoverAction) return;
    this.hoverAction = action;
    this.render();
  }

  fire(tag: string): void {
    const result = this.result;
    if (result === null || result.graph === undefined) {
      if (this.phase === "failed") return;
      this.queue.push(tag);
      this.ensureChecked();
      return;
    }
    this.stopPlaying();
    this.applyStep(tag);
    this.render();
  }

  /** Moves the walk by one step (or back to the start for "Init") without rendering. */
  private applyStep(tag: string): void {
    const result = this.result;
    if (result === null || result.graph === undefined) return;
    if (tag === "Init") {
      this.jumpTo(result.graph.init_indices[0] ?? 0);
      return;
    }
    const from = this.walk[this.cursor]?.state ?? -1;
    const edge = findEdge(result, from, tag);
    if (edge === null) {
      this.flash = { action: tag };
      return;
    }
    this.walk = [...this.walk.slice(0, this.cursor + 1), { state: edge.to, action: edge.action }];
    this.cursor = this.walk.length - 1;
  }

  /** Shortest path from the start to `state`, without rendering. */
  private jumpTo(state: number): void {
    const result = this.result;
    if (result === null) return;
    const path = pathToState(result, state);
    if (path.length === 0) return;
    this.walk = path;
    this.cursor = path.length - 1;
  }

  selectState(state: number): void {
    if (this.result === null) {
      this.ensureChecked();
      return;
    }
    this.stopPlaying();
    this.jumpTo(state);
    this.render();
  }

  stepBy(delta: number): void {
    this.stopPlaying();
    this.moveCursor(delta);
  }

  togglePlay(): void {
    if (this.playing) {
      this.stopPlaying();
      this.render();
      return;
    }
    if (this.walk.length < 2) return;
    if (this.cursor >= this.walk.length - 1) this.cursor = 0;
    this.playing = true;
    this.render();
    this.schedulePlay();
  }

  // --------------------------------------------------------------------------
  // Internals
  // --------------------------------------------------------------------------

  private syncedSpec(): BilingualSpec | null {
    if (this.buffer === this.starterTla) return this.chapter.starterSpec;
    if (this.buffer === this.fixedTla) return this.chapter.fixedSpec;
    return null;
  }

  /** Whether Next can go further: along the walk, or one edge out of its last state (not past a broken rule). */
  canStepForward(): boolean {
    if (this.cursor < this.walk.length - 1) return true;
    const last = this.walk[this.walk.length - 1];
    if (last === undefined) return false;
    if (this.violation !== null && this.violation.state === last.state) return false;
    return outgoingEdges(this.result, last.state).length > 0;
  }

  private moveCursor(delta: number): boolean {
    const target = this.cursor + delta;
    if (target >= 0 && target < this.walk.length) {
      this.cursor = target;
      this.render();
      return true;
    }
    if (delta > 0 && this.canStepForward()) {
      const state = this.walk[this.walk.length - 1]?.state ?? -1;
      const edge = outgoingEdges(this.result, state)[0];
      if (edge === undefined) return false;
      this.walk = [...this.walk, { state: edge.to, action: edge.action }];
      this.cursor = this.walk.length - 1;
      this.render();
      return true;
    }
    return false;
  }

  private schedulePlay(): void {
    clearTimeout(this.playTimer);
    if (!this.playing || this.destroyed) return;
    this.playTimer = setTimeout(() => {
      if (!this.playing || this.destroyed) return;
      if (this.cursor >= this.walk.length - 1 || !this.moveCursor(1)) {
        this.playing = false;
        this.render();
        return;
      }
      this.schedulePlay();
    }, STEP_PACE_MS);
  }

  private stopPlaying(): void {
    this.playing = false;
    clearTimeout(this.playTimer);
  }

  private async runCheck(trigger: "auto" | "user"): Promise<void> {
    const seq = ++this.checkSeq;
    const tla = this.buffer;
    const spec = this.syncedSpec() ?? this.lastSynced;
    const cfg = this.chapter.challenge.solutionCfg ?? spec.cfg;
    this.checkError = null;
    this.stopPlaying();
    this.phase = this.result === null ? "loading" : "checking";
    this.render();
    let result: WasmCheckResult;
    try {
      if (this.phase === "loading") {
        await this.wasm.whenReady();
        if (this.destroyed || seq !== this.checkSeq) return;
        this.phase = "checking";
        this.render();
      }
      result = await this.wasm.check({
        tla,
        cfg,
        deadlock: spec.checkOptions.deadlock,
        symbolic: spec.checkOptions.symbolic ?? false,
        symmetry: spec.checkOptions.symmetry ?? false,
        graph: true,
      });
    } catch (error) {
      if (this.destroyed || seq !== this.checkSeq) return;
      this.phase = "failed";
      this.queue = [];
      this.checkError = error instanceof Error ? error.message : String(error);
      console.error(`[tiger-tla learn] ${this.chapter.slug} check failed:`, error);
      this.render();
      return;
    }
    if (this.destroyed || seq !== this.checkSeq) return;
    this.phase = "ready";
    this.result = result;
    const walk = initialWalk(result);
    this.walk = walk;
    const isViolation = VIOLATION_STATUSES.has(result.status);
    this.violation = isViolation ? { state: walk[walk.length - 1]?.state ?? null, name: result.violated_name ?? null } : null;
    this.violationRevealed = trigger === "user";
    // Check jumps straight to the broken situation; the first (automatic) check starts at the start.
    this.cursor = trigger === "user" ? Math.max(0, walk.length - 1) : 0;
    if (trigger === "user" || tla !== this.starterTla) {
      try {
        this.verdict = this.chapter.challenge.verify(result, tla, cfg);
      } catch (error) {
        console.error(`[tiger-tla learn] ${this.chapter.slug} challenge.verify threw:`, error);
        this.verdict = { passed: false, feedback: `The challenge check itself failed: ${error instanceof Error ? error.message : String(error)}` };
      }
      if (this.verdict.passed) this.callbacks.onPassed(this.chapter.slug);
    }
    // Steps pressed while the checker loaded are applied before anyone sees the new state, so a toy
    // that starts a script on this render does not get its first steps undone by the queue.
    const queued = this.queue.splice(0);
    if (queued.length > 0) this.cursor = 0;
    for (const tag of queued) this.applyStep(tag);
    this.render();
  }

  toyContext(): ToyMountContext {
    const state = this.state;
    return {
      spec: state.synced ?? state.lastSynced,
      wasmResult: state.result,
      activeStep: state.currentState,
      activeAction: state.activeAction,
      highlightedAction: state.hoverAction,
      onFireAction: (tag) => this.fire(tag),
      onHoverAction: (tag) => this.hover(tag),
      onSelectStep: (index) => this.selectState(index),
    };
  }

  private render(): void {
    if (this.destroyed) return;
    const flash = this.flash;
    const state = this.state;
    this.specView?.render(state);
    this.graphView?.render(state);
    this.challengeView?.render(state);
    if (this.toy !== null) {
      try {
        this.toy.controller.update(this.toyContext());
      } catch (error) {
        console.error(`[tiger-tla learn] ${this.chapter.slug} toy update() threw:`, error);
      }
    }
    if (flash !== null && this.flash === flash) this.flash = null;
  }
}

// ============================================================================
// Words: the checker's verdict in plain sentences (tag + one ink sentence)
// ============================================================================

export interface Verdict {
  readonly tag: string;
  readonly tone: "violated" | "pass" | "default";
  readonly sentence: string;
}

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** What the checker said about the spec, for the graph cell. */
export const checkerVerdict = (state: Pick<StudioState, "phase" | "result" | "checkError" | "walk" | "chapter">): Verdict | null => {
  const module = state.chapter.starterSpec.moduleName;
  switch (state.phase) {
    case "idle":
      return null;
    case "loading":
      return { tag: "Loading", tone: "default", sentence: "The checker is loading. It is downloaded once." };
    case "checking":
      return { tag: "Checking", tone: "default", sentence: `Checking ${module}.` };
    case "failed":
      return { tag: "Not loaded", tone: "default", sentence: `The checker did not load: ${state.checkError ?? "unknown error"}. Reload the page to try again.` };
    case "ready":
      break;
  }
  const result = state.result;
  if (result === null) return null;
  const steps = Math.max(0, state.walk.length - 1);
  const total = result.graph?.state_count ?? result.distinct ?? 0;
  switch (result.status) {
    case "ok":
      return { tag: "Passed", tone: "pass", sentence: `No rule was broken in any of the ${plural(total, "state", "states")} the checker found.` };
    case "invariant":
    case "action_property":
    case "assertion":
      return { tag: "Violated", tone: "violated", sentence: `${result.violated_name ?? "A rule"} is broken after ${plural(steps, "step", "steps")}. The marked path is the shortest way there.` };
    case "deadlock":
      return { tag: "Violated", tone: "violated", sentence: `After ${plural(steps, "step", "steps")} nothing more can happen: the system is stuck. The marked path is the shortest way there.` };
    case "property":
      return { tag: "Violated", tone: "violated", sentence: `${result.violated_name ?? "A rule"} is broken: the marked steps can repeat forever, so what it promises never happens.` };
    case "parse_error":
      return { tag: "Parse error", tone: "default", sentence: `The spec did not parse${result.message === undefined ? "" : `: ${result.message}`}. Nothing was checked.` };
    default:
      return { tag: result.status.replace(/_/g, " "), tone: "default", sentence: `The checker stopped: ${result.message ?? result.status.replace(/_/g, " ")}.` };
  }
};

const on = (node: EventTarget, type: string, handler: (event: Event) => void, listeners: Array<() => void>): void => {
  node.addEventListener(type, handler);
  listeners.push(() => node.removeEventListener(type, handler));
};

// ============================================================================
// Spec part
// ============================================================================

class SpecView {
  readonly host: HTMLElement;
  private readonly handle: BilingualSpecHandle;
  private lastViolated: string | null = null;

  constructor(host: HTMLElement, studio: LearnStudio) {
    this.host = host;
    const state = studio.state;
    this.handle = mountBilingualSpec(host, {
      spec: state.synced ?? state.lastSynced,
      mode: state.mode,
      idBase: specIdBase(studio.chapter.slug),
      onModeChange: (mode) => studio.setMode(mode),
      onHoverAction: (action) => studio.hover(action),
      onSelectAction: (action) => studio.fire(action),
    });
  }

  render(state: StudioState): void {
    const spec = state.synced ?? state.lastSynced;
    this.handle.update({
      spec,
      staleNotice: state.stale ? "Showing the chapter's spec. The checker is using your edit below." : null,
      activeAction: state.activeAction,
      highlightedAction: state.hoverAction,
      changedVars: state.changedVars,
      violatedName: state.violatedName,
      flashAction: state.flash,
    });
    if (state.violatedName !== null && state.violatedName !== this.lastViolated) {
      const line = spec.lines.find((entry) => entry.ruleName === state.violatedName)?.line;
      if (line !== undefined) this.handle.revealLine(line);
    }
    this.lastViolated = state.violatedName;
  }

  destroy(): void {
    this.handle.destroy();
  }
}

// ============================================================================
// Graph part: verdict, the graph, the step controls, the state in words
// ============================================================================

/** The served markup of a part when the host holds it (it has `marker`), else the same markup written now. */
const adoptPart = (host: HTMLElement, marker: string, markup: () => string): void => {
  if (host.querySelector(marker) === null) host.innerHTML = markup();
};

const partOf = <T extends HTMLElement>(host: HTMLElement, name: string): T => {
  const node = host.querySelector<T>(`[data-part="${name}"]`);
  if (node === null) throw new Error(`[tiger-tla learn] a studio part's markup has no data-part="${name}"`);
  return node;
};

const setTag = (node: HTMLElement, verdict: Verdict | null): void => {
  node.hidden = verdict === null;
  node.className = `ui-tag${verdict?.tone === "violated" ? " ui-tag--violated" : verdict?.tone === "pass" ? " ui-tag--pass" : ""}`;
  node.textContent = verdict?.tag ?? "";
};

class GraphView {
  readonly host: HTMLElement;
  private readonly studio: LearnStudio;
  private readonly listeners: Array<() => void> = [];
  private readonly verdictTag: HTMLElement;
  private readonly verdictText: HTMLElement;
  private readonly runRow: HTMLElement;
  private readonly graph: StateGraphHandle;
  private readonly controls: HTMLElement;
  private readonly prevBtn: HTMLButtonElement;
  private readonly playBtn: HTMLButtonElement;
  private readonly nextBtn: HTMLButtonElement;
  private readonly position: HTMLElement;
  private readonly now: HTMLElement;

  constructor(host: HTMLElement, studio: LearnStudio) {
    this.host = host;
    this.studio = studio;
    const idBase = graphIdBase(studio.chapter.slug);
    adoptPart(host, '[data-part="run"]', () => graphPartHtml(idBase));
    this.verdictTag = partOf(host, "tag");
    this.verdictText = partOf(host, "sentence");
    this.runRow = partOf(host, "run-row");
    this.controls = partOf(host, "controls");
    this.prevBtn = partOf(host, "prev");
    this.playBtn = partOf(host, "play");
    this.nextBtn = partOf(host, "next");
    this.position = partOf(host, "position");
    this.now = partOf(host, "now");
    on(partOf(host, "run"), "click", () => studio.ensureChecked(), this.listeners);
    on(this.prevBtn, "click", () => studio.stepBy(-1), this.listeners);
    on(this.playBtn, "click", () => studio.togglePlay(), this.listeners);
    on(this.nextBtn, "click", () => studio.stepBy(1), this.listeners);
    const state = studio.state;
    this.graph = mountStateGraph(partOf(host, "graph"), {
      result: state.result,
      walk: state.walk,
      cursor: state.cursor,
      highlightedAction: state.hoverAction,
      violatedState: state.violatedState,
      describe: studio.toyDef.describe,
      label: studio.toyDef.label,
      onSelectState: (index) => studio.selectState(index),
      onHoverAction: (action) => studio.hover(action),
      idBase,
    });
  }

  render(state: StudioState): void {
    const verdict = checkerVerdict(state);
    setTag(this.verdictTag, verdict);
    this.verdictText.textContent = verdict?.sentence ?? GRAPH_IDLE_SENTENCE;
    this.runRow.hidden = state.phase !== "idle";
    this.graph.update({
      result: state.result,
      walk: state.walk,
      cursor: state.cursor,
      highlightedAction: state.hoverAction,
      violatedState: state.violatedState,
    });
    const hasWalk = state.walk.length > 0;
    this.controls.hidden = !hasWalk;
    this.prevBtn.disabled = !hasWalk || state.cursor <= 0;
    this.nextBtn.disabled = !hasWalk || !this.studio.canStepForward();
    this.playBtn.disabled = state.walk.length < 2;
    this.playBtn.textContent = state.playing ? "Pause" : state.cursor >= state.walk.length - 1 && state.walk.length > 1 ? "Replay" : "Play";
    this.position.textContent = !hasWalk ? "" : state.cursor === 0 ? "Start" : `Step ${state.cursor} of ${state.walk.length - 1}`;
    const values = state.currentState < 0 ? null : parseStateText(state.result?.states_text?.[state.currentState] ?? "");
    this.now.textContent = values === null ? "" : `${state.activeAction === null ? "At the start" : `After ${state.activeAction}`}: ${this.studio.toyDef.describe(values)}`;
  }

  destroy(): void {
    for (const off of this.listeners.splice(0)) off();
    this.graph.destroy();
    this.host.replaceChildren();
  }
}

// ============================================================================
// Challenge part: the editor, Check, the verdict, the hint, then Apply fix
// ============================================================================

class ChallengeView {
  readonly host: HTMLElement;
  private readonly studio: LearnStudio;
  private readonly listeners: Array<() => void> = [];
  private readonly editor: HTMLTextAreaElement;
  private readonly checkBtn: HTMLButtonElement;
  private readonly fixBtn: HTMLButtonElement;
  private readonly tag: HTMLElement;
  private readonly feedback: HTMLElement;
  private shownSentence = CHALLENGE_IDLE_SENTENCE;

  constructor(host: HTMLElement, studio: LearnStudio) {
    this.host = host;
    this.studio = studio;
    adoptPart(host, '[data-part="editor"]', () => challengePartHtml(studio.chapter));
    this.editor = partOf(host, "editor");
    this.checkBtn = partOf(host, "check");
    this.fixBtn = partOf(host, "fix");
    this.tag = partOf(host, "tag");
    this.feedback = partOf(host, "sentence");
    on(this.checkBtn, "click", () => studio.check(), this.listeners);
    on(this.fixBtn, "click", () => studio.applyFix(), this.listeners);
    on(partOf(host, "reset"), "click", () => studio.reset(), this.listeners);
    // Whatever the reader typed before the page took over stays theirs.
    if (this.editor.value !== studio.state.buffer) studio.editBuffer(this.editor.value);
    on(this.editor, "input", () => studio.editBuffer(this.editor.value), this.listeners);
    on(
      this.editor,
      "keydown",
      (event) => {
        if (event instanceof KeyboardEvent && event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
          event.preventDefault();
          studio.check();
        }
      },
      this.listeners,
    );
  }

  render(state: StudioState): void {
    if (this.editor.value !== state.buffer) this.editor.value = state.buffer;
    this.editor.rows = editorRows(state.buffer);
    // Never disabled: the press that starts the checker loading must still land as a click
    // (pointerdown loads it, click checks). Pressing it again while busy starts a newer check.
    const busy = state.phase === "loading" || state.phase === "checking";
    this.checkBtn.setAttribute("aria-busy", busy ? "true" : "false");
    this.checkBtn.textContent = busy ? "Checking…" : "Check";
    this.fixBtn.disabled = state.isFixApplied;
    const verdict = state.verdict;
    const violated = state.result !== null && VIOLATION_STATUSES.has(state.result.status);
    const shown: Verdict | null =
      verdict === null
        ? state.passed
          ? { tag: "Passed", tone: "pass", sentence: "You solved this chapter before. Edit the spec and press Check to try again." }
          : null
        : verdict.passed
          ? { tag: "Passed", tone: "pass", sentence: verdict.feedback }
          : { tag: violated ? "Violated" : "Not yet", tone: violated ? "violated" : "default", sentence: verdict.feedback };
    setTag(this.tag, shown);
    // The verify feedback is chapter text: code in it is marked with backticks.
    const sentence = shown?.sentence ?? CHALLENGE_IDLE_SENTENCE;
    if (sentence !== this.shownSentence) {
      this.shownSentence = sentence;
      this.feedback.innerHTML = inlineHtml(sentence);
    }
  }

  destroy(): void {
    for (const off of this.listeners.splice(0)) off();
    this.host.replaceChildren();
  }
}

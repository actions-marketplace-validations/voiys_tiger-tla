/**
 * The imperative half of the playground: CodeMirror 6 + LSP workspace
 * (/editor.bundle.js), the selection bus (/bus.js) and the CsrGraph state
 * graph (/visualizer.js). One Studio per page mount.
 *
 * The page draws its own trace stepper and table (tree.ts) and drives the bus
 * through `goStep` / `setPlaying`; the visualizer's own timeline and trace
 * list render into detached elements that never enter the document, so the
 * page shows one counter and one set of controls.
 *
 * The Foldkit program owns every piece of UI state; the Studio only owns the
 * third-party widgets and reports what happens inside them through `emit`
 * (wired to the program's inbound Port). Hosts arrive through Foldkit Mounts
 * (`attachWorkspace` / `attachVisualizer`) and may arrive before the assets
 * have loaded; the Studio builds each widget as soon as both are present.
 *
 * Wasm: `ctx.wasm` is a page lease on the shared worker. The Studio talks LSP
 * through it and never terminates the worker; the router releases the lease
 * after the page's `dispose()`.
 */
import type { WasmCheckResult, WasmClient } from "../../contracts.ts";
import { isFigureId, isFigureReady, mountFigureHost, type FigureHostHandle } from "../../figures/host.ts";
import { FIGURES } from "../../figures/registry.ts";
import { modelFromLive, type CheckResult as FigureCheckResult } from "../../figures/runtime/trace.ts";
import type { StepperModel } from "../../figures/runtime/types.ts";
import {
  loadBusModule,
  loadEditorBundle,
  loadPresetCatalog,
  loadVisualizerModule,
  type Bus,
  type EditorViewLike,
  type GraphModel,
  type LiveStepPayload,
  type LspDiagnostic,
  type LspTransport,
  type PlaygroundWorkspace,
  type PresetCatalog,
  type TigerTlaEditor,
  type VisualizerModule,
} from "./legacy.ts";
import { PG_IDS, columnOrder } from "./tree.ts";

export type EditorFile = "tla" | "cfg";

export type StudioEvent =
  | { readonly _tag: "Edited" }
  | { readonly _tag: "Diagnostics"; readonly file: EditorFile; readonly errors: number; readonly warnings: number }
  | { readonly _tag: "Playback"; readonly playing: boolean; readonly speed: number; readonly canPlay: boolean }
  /** The bus moved to another trace step; `source` says who moved it (the page's own moves are "shell"). */
  | { readonly _tag: "Step"; readonly index: number; readonly source: string }
  | { readonly _tag: "Shortcut"; readonly play: boolean }
  | { readonly _tag: "WidgetFailed"; readonly widget: "editor" | "graph" | "lsp" | "figure"; readonly message: string };

/**
 * The figure a Start here example can show beside its trace: `shown` (the page renders its host, the
 * live trace is pushed into it once mounted), or `unparsed` when the reader's edit changed the states
 * so the figure's own `read` no longer understands them.
 */
export type FigureSummary =
  | { readonly status: "shown"; readonly id: string }
  | { readonly status: "unparsed"; readonly id: string };

export interface TraceSummary {
  readonly vars: ReadonlyArray<string>;
  readonly rows: ReadonlyArray<{ readonly action: string | null; readonly values: Readonly<Record<string, string>> }>;
  readonly loopTo: number | null;
}

export interface ResultSummary {
  readonly status: string;
  readonly exitCode: number;
  readonly distinct: number | null;
  readonly generated: number | null;
  readonly depth: number | null;
  readonly elapsedMs: number;
  readonly violatedName: string | null;
  readonly message: string | null;
  readonly errorFile: EditorFile | null;
  readonly errorLine: number | null;
  readonly errorCol: number | null;
  readonly traceSteps: number;
  readonly traceKind: string | null;
  readonly stateCount: number | null;
  readonly symbolicActive: boolean;
  readonly symbolicProved: boolean;
  readonly symbolicK: number | null;
  readonly symmetryActive: boolean;
  readonly symmetryFallback: string | null;
  readonly pluscal: boolean;
  /** The trace as the page's table shows it, or null without one. */
  readonly trace: TraceSummary | null;
}

interface Assets {
  readonly catalog: PresetCatalog;
  readonly bus: Bus;
  readonly visualizer: VisualizerModule;
  readonly editor: TigerTlaEditor;
}

const DIAGNOSTICS_THROTTLE_MS = 120;

/** id of the visible line under the editor that says how Tab behaves in it. */
export const EDITOR_HINT_ID = PG_IDS.editorHint;

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/**
 * The bundle scrolls each marked step's line into view, and CodeMirror does that by scrolling every
 * scrollable ancestor, the window too (`win.scrollBy`, only in its measure pass): on a phone every check
 * and every step would carry the reader up to the editor, away from the result. The page owns the
 * window's scroll, so the view measures with the window's `scrollBy` turned off; it still scrolls inside
 * itself. (A drag-select past the editor's edge scrolls the window from another path, untouched.)
 */
const keepWindowStill = (view: EditorViewLike): void => {
  const measure = view.measure.bind(view);
  view.measure = (flush?: boolean): void => {
    const win = view.dom.ownerDocument.defaultView;
    if (win === null) return measure(flush);
    const scrollBy = win.scrollBy;
    win.scrollBy = (() => undefined) as typeof win.scrollBy;
    try {
      measure(flush);
    } finally {
      win.scrollBy = scrollBy;
    }
  };
};

export class Studio {
  private readonly wasm: WasmClient;
  private readonly emit: (event: StudioEvent) => void;
  private assets: Promise<Assets> | null = null;
  private loaded: Assets | null = null;
  private disposed = false;

  private docs = { tla: "", cfg: "" };
  private suppressChange = 0;
  /** True once an edit has been reported since the last `setDocs` / `markClean`. */
  private dirty = false;

  private workspaceHost: HTMLElement | null = null;
  private workspace: PlaygroundWorkspace | null = null;
  private readonly lspUnsubscribers = new Map<(message: string) => void, () => void>();

  private visualizerHost: HTMLElement | null = null;
  private visualizer: { readonly destroy: () => void } | null = null;
  private labelObserver: MutationObserver | null = null;

  /** The live model for the figure of the latest result, and the figure mounted from it. */
  private liveFigure: { readonly id: string; readonly model: StepperModel } | null = null;
  private figure: { readonly id: string; readonly handle: FigureHostHandle } | null = null;
  private lastLiveStep: LiveStepPayload | null = null;
  /** After the fixed version passes: the definitions the fix changed, shown in place of the start state's `Init`. */
  private fixMarks: LiveStepPayload | null = null;
  private busUnsubscribe: (() => void) | null = null;

  private readonly diagnostics = new Map<EditorFile, { errors: number; warnings: number }>();
  private readonly diagnosticsTimers = new Map<EditorFile, ReturnType<typeof setTimeout>>();
  private readonly pendingDiagnostics = new Map<EditorFile, ReadonlyArray<LspDiagnostic>>();

  constructor(wasm: WasmClient, emit: (event: StudioEvent) => void) {
    this.wasm = wasm;
    this.emit = (event) => {
      if (!this.disposed) emit(event);
    };
  }

  /** Loads presets, bus, visualizer and editor bundle in parallel (idempotent). */
  boot(): Promise<PresetCatalog> {
    if (this.assets === null) {
      this.assets = Promise.all([loadPresetCatalog(), loadBusModule(), loadVisualizerModule(), loadEditorBundle()]).then(
        ([catalog, busModule, visualizer, editor]) => {
          const assets: Assets = { catalog, bus: busModule.createBus(), visualizer, editor };
          this.loaded = assets;
          if (!this.disposed) {
            this.wireBus(assets.bus);
            this.buildWorkspace();
            this.buildVisualizer();
          }
          return assets;
        },
      );
      // Mounts may be waiting on this; the Foldkit command reports the failure.
      this.assets.catch(() => undefined);
    }
    return this.assets.then((assets) => assets.catalog);
  }

  // -------------------------------------------------------------------------
  // Documents
  // -------------------------------------------------------------------------

  getDocs(): { readonly tla: string; readonly cfg: string } {
    const workspace = this.workspace;
    return workspace === null ? { ...this.docs } : { tla: workspace.getTla(), cfg: workspace.getCfg() };
  }

  /** Programmatic load (preset, share, legacy link): never counts as a user edit. */
  setDocs(tla: string, cfg: string): void {
    this.docs = { tla, cfg };
    this.dirty = false;
    this.lastLiveStep = null;
    this.fixMarks = null;
    const workspace = this.workspace;
    if (workspace === null) return;
    this.suppressChange += 1;
    try {
      workspace.setDocs(tla, cfg);
    } finally {
      this.suppressChange -= 1;
    }
  }

  /**
   * The page took a snapshot of the docs (a check started, a share was posted):
   * the next keystroke must report `Edited` again so the result goes stale.
   */
  markClean(): void {
    this.dirty = false;
  }

  focusEditor(file: EditorFile): void {
    const workspace = this.workspace;
    if (workspace === null) return;
    (file === "tla" ? workspace.tlaView : workspace.cfgView).focus();
  }

  /** Deferred one frame so a tab switch in the same update has painted first. */
  gotoLine(file: EditorFile, line: number, col: number | null): void {
    requestAnimationFrame(() => {
      if (this.disposed) return;
      this.gotoLineNow(file, line, col);
    });
  }

  private gotoLineNow(file: EditorFile, line: number, col: number | null): void {
    const workspace = this.workspace;
    if (workspace === null) return;
    const view = file === "tla" ? workspace.tlaView : workspace.cfgView;
    const doc = view.state.doc;
    const target = doc.line(Math.max(1, Math.min(doc.lines, line)));
    const offset = col !== null && col > 0 ? Math.min(target.length, col - 1) : 0;
    const pos = target.from + offset;
    view.dispatch({ selection: { anchor: pos, head: col !== null && col > 0 ? pos : target.to }, scrollIntoView: true });
    view.focus();
  }

  private onEditorChange(): void {
    if (this.suppressChange > 0 || this.dirty) return;
    this.dirty = true;
    this.emit({ _tag: "Edited" });
  }

  // -------------------------------------------------------------------------
  // Workspace (CodeMirror 6 + LSP)
  // -------------------------------------------------------------------------

  attachWorkspace(host: Element): void {
    if (!(host instanceof HTMLElement)) throw new Error("playground: workspace host must be an HTMLElement");
    this.detachWorkspace();
    this.workspaceHost = host;
    this.buildWorkspace();
  }

  detachWorkspace(): void {
    const workspace = this.workspace;
    if (workspace !== null) {
      this.docs = { tla: workspace.getTla(), cfg: workspace.getCfg() };
      this.workspace = null;
      try {
        workspace.disconnect();
      } finally {
        workspace.tlaView.destroy();
        workspace.cfgView.destroy();
      }
    }
    for (const unsubscribe of this.lspUnsubscribers.values()) unsubscribe();
    this.lspUnsubscribers.clear();
    for (const timer of this.diagnosticsTimers.values()) clearTimeout(timer);
    this.diagnosticsTimers.clear();
    this.pendingDiagnostics.clear();
    this.workspaceHost?.replaceChildren();
    this.workspaceHost = null;
  }

  private buildWorkspace(): void {
    const host = this.workspaceHost;
    const assets = this.loaded;
    if (this.disposed || host === null || assets === null || this.workspace !== null) return;
    const tlaHost = document.createElement("div");
    tlaHost.className = "cm-host pg-cm pg-cm-tla";
    tlaHost.dataset.file = "tla";
    const cfgHost = document.createElement("div");
    cfgHost.className = "cm-host pg-cm pg-cm-cfg";
    cfgHost.dataset.file = "cfg";
    host.replaceChildren(tlaHost, cfgHost);

    let workspace: PlaygroundWorkspace;
    try {
      workspace = assets.editor.createPlaygroundWorkspace({
        tlaParent: tlaHost,
        cfgParent: cfgHost,
        initialTla: this.docs.tla,
        initialCfg: this.docs.cfg,
        onTlaChange: () => this.onEditorChange(),
        onCfgChange: () => this.onEditorChange(),
        onRunCheck: () => this.emit({ _tag: "Shortcut", play: false }),
        onRunCheckPlay: () => this.emit({ _tag: "Shortcut", play: true }),
        onHoverAction: (name) => this.loaded?.bus.highlightAction(name, "editor"),
        onDiagnostics: (uri, diagnostics) => this.queueDiagnostics(uri.endsWith(".cfg") ? "cfg" : "tla", diagnostics),
      });
    } catch (error) {
      host.replaceChildren();
      console.error("[tiger-tla] playground editor failed to start:", error);
      this.emit({ _tag: "WidgetFailed", widget: "editor", message: messageOf(error) });
      return;
    }
    keepWindowStill(workspace.tlaView);
    keepWindowStill(workspace.cfgView);
    workspace.tlaView.contentDOM.setAttribute("tabindex", "0");
    workspace.cfgView.contentDOM.setAttribute("tabindex", "0");
    // The editor keeps Tab for indenting: the way out (Escape, then Tab) is its description.
    workspace.tlaView.contentDOM.setAttribute("aria-describedby", EDITOR_HINT_ID);
    workspace.cfgView.contentDOM.setAttribute("aria-describedby", EDITOR_HINT_ID);
    this.workspace = workspace;
    const shown = this.liveHighlight(this.lastLiveStep);
    if (shown !== null) workspace.setLiveHighlight(shown);
    this.connectLsp(workspace);
  }

  /** Connects once the wasm is up: the bundle's LSP `initialize` times out after 5 s. */
  private connectLsp(workspace: PlaygroundWorkspace): void {
    this.wasm.whenReady().then(
      () => {
        if (this.disposed || this.workspace !== workspace) return;
        const transport: LspTransport = {
          send: (message) => this.wasm.sendLsp(message),
          subscribe: (handler) => {
            this.lspUnsubscribers.get(handler)?.();
            this.lspUnsubscribers.set(handler, this.wasm.onLspMessage(handler));
          },
          unsubscribe: (handler) => {
            this.lspUnsubscribers.get(handler)?.();
            this.lspUnsubscribers.delete(handler);
          },
        };
        workspace.connect(transport);
      },
      (error: unknown) => {
        if (this.disposed) return;
        this.emit({ _tag: "WidgetFailed", widget: "lsp", message: messageOf(error) });
      },
    );
  }

  /** LSP republishes on every keystroke; the page hears at most one count per file per 120 ms. */
  private queueDiagnostics(file: EditorFile, diagnostics: ReadonlyArray<LspDiagnostic>): void {
    this.pendingDiagnostics.set(file, diagnostics);
    if (this.diagnosticsTimers.has(file)) return;
    this.diagnosticsTimers.set(
      file,
      setTimeout(() => {
        this.diagnosticsTimers.delete(file);
        const latest = this.pendingDiagnostics.get(file) ?? [];
        this.pendingDiagnostics.delete(file);
        let errors = 0;
        let warnings = 0;
        for (const diagnostic of latest) {
          if ((diagnostic.severity ?? 1) === 1) errors += 1;
          else warnings += 1;
        }
        const previous = this.diagnostics.get(file);
        if (previous !== undefined && previous.errors === errors && previous.warnings === warnings) return;
        this.diagnostics.set(file, { errors, warnings });
        this.emit({ _tag: "Diagnostics", file, errors, warnings });
      }, DIAGNOSTICS_THROTTLE_MS),
    );
  }

  // -------------------------------------------------------------------------
  // Visualizer (CsrGraph + timeline + trace)
  // -------------------------------------------------------------------------

  attachVisualizer(host: Element): void {
    if (!(host instanceof HTMLElement)) throw new Error("playground: visualizer host must be an HTMLElement");
    this.detachVisualizer();
    this.visualizerHost = host;
    this.buildVisualizer();
  }

  detachVisualizer(): void {
    this.labelObserver?.disconnect();
    this.labelObserver = null;
    const visualizer = this.visualizer;
    this.visualizer = null;
    visualizer?.destroy();
    this.visualizerHost?.replaceChildren();
    this.visualizerHost = null;
  }

  private buildVisualizer(): void {
    const host = this.visualizerHost;
    const assets = this.loaded;
    if (this.disposed || host === null || assets === null || this.visualizer !== null) return;
    const graphEl = document.createElement("div");
    graphEl.className = "pg-slot-graph";
    // Detached on purpose: the page owns the trace stepper and table (one counter, one set of controls).
    const timelineEl = document.createElement("div");
    const traceEl = document.createElement("div");
    host.replaceChildren(graphEl);
    try {
      this.visualizer = assets.visualizer.createVisualizer({
        bus: assets.bus,
        graphEl,
        timelineEl,
        traceEl,
        onLiveStep: (payload) => {
          this.lastLiveStep = payload;
          this.workspace?.setLiveHighlight(this.liveHighlight(payload));
        },
      });
    } catch (error) {
      host.replaceChildren();
      console.error("[tiger-tla] playground visualizer failed to start:", error);
      this.emit({ _tag: "WidgetFailed", widget: "graph", message: messageOf(error) });
      return;
    }
    this.labelObserver = new MutationObserver(() => relabelPathNodes(graphEl));
    this.labelObserver.observe(graphEl, { subtree: true, childList: true, attributes: true, attributeFilter: ["aria-label"] });
  }

  private wireBus(bus: Bus): void {
    let last = { playing: false, speed: 1, canPlay: false };
    const off = bus.subscribe((state, changed, source) => {
      if (changed.includes("activeStep") && state.model?.trace) {
        this.emit({ _tag: "Step", index: state.activeStep, source });
        this.followStep();
        const figure = this.figure;
        if (figure !== null && source !== "figure" && figure.handle.step() !== state.activeStep) figure.handle.goTo(state.activeStep);
      }
      if (!changed.includes("playing") && !changed.includes("playSpeed") && !changed.includes("model")) return;
      const next = { playing: state.playing, speed: state.playSpeed, canPlay: canPlay(state.model) };
      if (next.playing === last.playing && next.speed === last.speed && next.canPlay === last.canPlay) return;
      last = next;
      this.emit({ _tag: "Playback", ...next });
    });
    this.busUnsubscribe = () => {
      off();
    };
  }

  // -------------------------------------------------------------------------
  // Results + playback
  // -------------------------------------------------------------------------

  /** Builds the graph model, hands it to the bus (all views redraw) and summarizes it. */
  showResult(
    result: WasmCheckResult,
    meta: { readonly presetId: string | null; readonly title: string | null; readonly tla: string; readonly cfg: string },
  ): ResultSummary {
    const assets = this.loaded;
    if (assets === null) throw new Error("playground: result arrived before the visualizer loaded");
    const model = assets.visualizer.modelFromWasmResult(result, {
      id: meta.presetId,
      title: meta.title,
      tla: meta.tla,
      cfg: meta.cfg,
      rawDistinct: null,
    });
    assets.bus.setModel(model, "shell");
    // Land on the last step, so the broken state is on screen without a click (DESIGN 3a, figures).
    const steps = model.trace?.steps.length ?? 0;
    if (steps > 1) assets.bus.setActiveStep(steps - 1, "shell");
    return summarize(result, model, meta.tla);
  }

  /**
   * The drawing is wider than a narrow pane and scrolls sideways in its own region: keep the step on
   * screen in view (after the visualizer has moved its selection ring).
   */
  followStep(): void {
    requestAnimationFrame(() => {
      const host = this.visualizerHost;
      if (this.disposed || host === null) return;
      const region = host.closest<HTMLElement>(".pg-graph-scroll");
      if (region === null) return;
      const scrolls = region.scrollWidth > region.clientWidth + 1;
      // The zoom buttons sit at the drawing's far edge: only offered when the drawing fits its region.
      region.toggleAttribute("data-scrolls", scrolls);
      const node = host.querySelector<SVGGraphicsElement>(".viz-node.is-selected");
      if (node === null || !scrolls) return;
      const box = node.getBoundingClientRect();
      const frame = region.getBoundingClientRect();
      const centre = box.left + box.width / 2 - frame.left + region.scrollLeft;
      region.scrollLeft = Math.max(0, Math.min(region.scrollWidth - region.clientWidth, centre - region.clientWidth / 2));
    });
  }

  /** Moves the trace to step `index` (clamped by the bus). */
  goStep(index: number): void {
    const bus = this.loaded?.bus;
    if (bus === undefined) return;
    bus.setPlaying(false, "shell");
    bus.setActiveStep(index, "page");
  }

  // -------------------------------------------------------------------------
  // Figure (a Start here example with a finished figure)
  // -------------------------------------------------------------------------

  /**
   * Builds the figure's model from a live result. Loads the figure's module on first use (the playground
   * never carries a figure it does not show). Returns null when `id` has no ready figure.
   */
  async prepareFigure(id: string, kind: "buggy" | "fixed", result: WasmCheckResult): Promise<FigureSummary | null> {
    if (!isFigureId(id) || !isFigureReady(id)) return null;
    const entry = FIGURES[id];
    if (entry === undefined) throw new Error(`playground: figure ${id} is ready but not registered`);
    const module = await entry.module();
    if (module.FIGURE === undefined) throw new Error(`playground: figure ${id} has no FIGURE to read a live trace with`);
    let model: StepperModel;
    try {
      model = modelFromLive(module.FIGURE, kind, result as unknown as FigureCheckResult);
    } catch (error) {
      // Expected after an edit that changes the variables: the page says so in place of the figure.
      this.liveFigure = null;
      console.info(`[tiger-tla] the ${id} figure cannot read this trace: ${messageOf(error)}`);
      return { status: "unparsed", id };
    }
    this.liveFigure = { id, model };
    const mounted = this.figure;
    if (mounted !== null && mounted.id === id) mounted.handle.setModel(model, { step: this.activeStep(), instant: true });
    return { status: "shown", id };
  }

  /**
   * Mounts the figure in its host (tree.ts: `figureHostTree(id, { controls: false })`): the page's trace
   * stepper drives it through the handle, and a step taken on the drawing itself (its keys) moves the bus.
   * The handle holds the live model until the drawing has loaded.
   */
  attachFigure(host: Element): void {
    if (!(host instanceof HTMLElement)) throw new Error("playground: figure host must be an HTMLElement");
    const id = (host.dataset.mount ?? "").replace(/^figure:/, "");
    this.detachFigure();
    const handle = mountFigureHost(host, {
      onStep: (step) => {
        const bus = this.loaded?.bus;
        if (bus !== undefined && bus.get().activeStep !== step) bus.setActiveStep(step, "figure");
      },
    });
    this.figure = { id, handle };
    const live = this.liveFigure;
    if (live !== null && live.id === id) handle.setModel(live.model, { step: this.activeStep(), instant: true });
    handle.mounted.then((ok) => {
      if (!ok && this.figure?.handle === handle) this.emit({ _tag: "WidgetFailed", widget: "figure", message: "the drawing did not load" });
    });
  }

  detachFigure(): void {
    const figure = this.figure;
    this.figure = null;
    figure?.handle.destroy();
  }

  /** Rows in the current trace (the start counts), 0 without one. */
  traceLength(): number {
    return this.loaded?.bus.get().model?.trace?.steps.length ?? 0;
  }

  /** The active trace step, or 0 without a trace. */
  activeStep(): number {
    return this.loaded?.bus.get().activeStep ?? 0;
  }

  clearResult(): void {
    this.fixMarks = null;
    this.loaded?.bus.setModel(null, "shell");
  }

  /**
   * Marks the definitions a fix changed (`names`: an action, then optionally a second definition), in
   * place of the `Init` the visualizer marks for the start state. The bundle marks one block as the step's
   * action (ink bar) and one as broken (signal bar): the page restyles the second as the first while its
   * editor host says `data-marks="fix"`. A step the reader picks on the drawing still shows its own action.
   */
  markFix(names: ReadonlyArray<string>): void {
    const [first, second] = names;
    if (first === undefined || names.length > 2) throw new Error(`playground: markFix takes one or two definitions, got ${names.length}`);
    this.fixMarks = { actionName: first, violatedName: second ?? null, changedVars: [], stateValues: {}, isHoverPreview: false };
    this.workspace?.setLiveHighlight(this.fixMarks);
  }

  /** What the editor marks for the visualizer's `payload`: the fix's marks while they stand and the start state is on screen. */
  private liveHighlight(payload: LiveStepPayload | null): LiveStepPayload | null {
    const marks = this.fixMarks;
    if (marks === null) return payload;
    const atStart = payload === null || payload.actionName === null || payload.actionName === undefined || payload.actionName === "Init";
    return atStart && payload?.isHoverPreview !== true ? marks : payload;
  }

  setPlaying(on: boolean): void {
    const bus = this.loaded?.bus;
    if (bus === undefined) return;
    const state = bus.get();
    if (on && state.model?.trace !== null && state.model?.trace !== undefined && state.activeStep >= state.model.trace.steps.length - 1) {
      bus.setActiveStep(0, "shell");
    }
    bus.setPlaying(on, "shell");
  }

  setSpeed(speed: number): void {
    this.loaded?.bus.setPlaySpeed(speed, "shell");
  }

  dispose(): void {
    if (this.disposed) return;
    this.detachFigure();
    this.detachVisualizer();
    this.detachWorkspace();
    this.disposed = true;
    this.loaded?.bus.setPlaying(false, "shell");
    this.busUnsubscribe?.();
    this.busUnsubscribe = null;
  }
}

/**
 * The visualizer names a path node by the states it counts ("Step 5 of 5", the start being step 1).
 * The page counts steps ("Start", then "Step 4 of 4"), so its path nodes are renamed to match: one
 * counter, read the same way on the table, the stepper and the drawing. A node the asset renames
 * again (a new selection, a redraw) is renamed again; `data-pg-label` remembers what was written.
 */
const PATH_LABEL = /^Steps? ([\d,]+) of (\d+)$/;

export const pathNodeLabel = (label: string): string | null => {
  const match = PATH_LABEL.exec(label);
  if (match === null) return null;
  const total = Number(match[2]) - 1;
  const parts = (match[1] ?? "").split(",").map((n) => Number(n) - 1);
  const named = parts.map((step, index) => (step === 0 ? (index === 0 ? "Start" : "start") : `${index === 0 ? "Step" : "step"} ${step}`));
  const position = parts.every((step) => step === 0) ? named.join(" and ") : `${named.join(" and ")} of ${total}`;
  return position;
};

const relabelPathNodes = (root: Element): void => {
  for (const node of root.querySelectorAll<SVGElement>(".viz-node[aria-label]")) {
    const current = node.getAttribute("aria-label") ?? "";
    if (current === node.dataset.pgLabel) continue;
    const next = pathNodeLabel(current);
    if (next === null) continue;
    node.dataset.pgLabel = next;
    node.setAttribute("aria-label", next);
  }
};

const canPlay = (model: GraphModel | null): boolean =>
  model !== null && ((model.trace !== null && model.trace.steps.length > 1) || (model.graph !== null && model.graph.state_count > 1));

const finite = (value: number | undefined): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);

export const summarize = (result: WasmCheckResult, model: GraphModel, tla: string): ResultSummary => {
  const error = model.error;
  return {
    status: result.status,
    exitCode: result.exit_code,
    distinct: finite(result.distinct),
    generated: finite(result.generated),
    depth: finite(result.depth),
    elapsedMs: result.elapsed_ms,
    violatedName: result.violated_name ?? null,
    message: result.message ?? error?.message ?? null,
    errorFile: error === null ? null : error.kind === "config" ? "cfg" : "tla",
    errorLine: error?.line ?? null,
    errorCol: error?.col ?? null,
    traceSteps: model.trace?.steps.length ?? 0,
    traceKind: model.trace?.kind ?? null,
    stateCount: model.graph?.state_count ?? null,
    symbolicActive: result.symbolic_active === true,
    symbolicProved: result.symbolic_proved === true,
    symbolicK: finite(result.symbolic_k),
    symmetryActive: result.auto_sym_active === true,
    symmetryFallback: result.auto_sym_fallback ?? null,
    pluscal: result.translated_pluscal === true,
    trace:
      model.trace === null
        ? null
        : {
            vars: columnOrder(tla, model.vars, result.violated_name ?? null),
            rows: model.trace.steps.map((step) => ({ action: step.action, values: step.values })),
            loopTo: model.trace.loop_to ?? null,
          },
  };
};

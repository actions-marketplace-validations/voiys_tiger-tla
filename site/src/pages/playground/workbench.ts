/**
 * Typed loaders for the reused zero-dependency workbench modules in
 * site/public (copied verbatim from docs/ by scripts/sync-assets.ts):
 *
 *   /bus.js            ES module: createBus()
 *   /visualizer.js     ES module: createVisualizer(), modelFromWasmResult()
 *   /editor.bundle.js  classic script: window.TigerTlaEditor.createPlaygroundWorkspace()
 *
 * They are fetched at runtime (never bundled), so every module's shape is
 * checked on load and a mismatch fails loudly with the file name instead of
 * surfacing later as `undefined is not a function`. (/presets.js is `PresetSource`'s, src/data.)
 */
import type { WasmCheckResult } from "../../contracts.ts";

// ---------------------------------------------------------------------------
// Selection bus (docs/bus.js)
// ---------------------------------------------------------------------------

export type PlaySpeed = 0.5 | 1 | 2;

export interface BusState {
  readonly model: GraphModel | null;
  readonly activeStep: number;
  readonly selectedStateId: number | null;
  readonly highlightedAction: string | null;
  readonly playing: boolean;
  readonly playSpeed: PlaySpeed;
  readonly exploring: boolean;
}

export interface Bus {
  readonly get: () => BusState;
  readonly subscribe: (listener: (state: BusState, changed: ReadonlyArray<string>, source: string) => void) => () => boolean;
  readonly setModel: (model: GraphModel | null, source?: string) => void;
  readonly setActiveStep: (index: number, source?: string) => void;
  readonly highlightAction: (name: string | null, source?: string) => void;
  readonly setPlaying: (on: boolean, source?: string) => void;
  readonly setPlaySpeed: (speed: number, source?: string) => void;
}

// ---------------------------------------------------------------------------
// Visualizer (docs/visualizer.js)
// ---------------------------------------------------------------------------

export interface TraceStep {
  readonly action: string | null;
  readonly values: Readonly<Record<string, string>>;
  readonly state?: number | null;
}

/** The `tiger-tla.graph/1` model built by `modelFromWasmResult` (fields P-05 reads). */
export interface GraphModel {
  readonly result: WasmCheckResult;
  readonly vars: ReadonlyArray<string>;
  readonly trace: { readonly kind: string; readonly steps: ReadonlyArray<TraceStep>; readonly loop_to?: number | null } | null;
  readonly graph: { readonly state_count: number } | null;
  readonly error: {
    readonly kind: string;
    readonly message: string;
    readonly line: number | null;
    readonly col: number | null;
    readonly file: string | null;
  } | null;
}

export interface LiveStepPayload {
  readonly actionName?: string | null;
  readonly changedVars?: ReadonlyArray<string>;
  readonly stateValues?: Readonly<Record<string, string>>;
  /** The editor marks this definition's block as broken (a second mark the page may restyle). */
  readonly violatedName?: string | null;
  readonly isHoverPreview?: boolean;
}

export interface VisualizerModule {
  readonly createVisualizer: (options: {
    readonly bus: Bus;
    readonly graphEl: Element;
    readonly timelineEl: Element;
    readonly traceEl: Element;
    readonly onLiveStep?: (payload: LiveStepPayload | null) => void;
  }) => { readonly destroy: () => void };
  readonly modelFromWasmResult: (
    result: WasmCheckResult,
    meta: {
      readonly id: string | null;
      readonly title: string | null;
      readonly tla: string;
      readonly cfg: string;
      readonly rawDistinct: number | null;
    },
  ) => GraphModel;
}

// ---------------------------------------------------------------------------
// CodeMirror 6 + LSP workspace (docs/editor.bundle.js)
// ---------------------------------------------------------------------------

export interface LspTransport {
  readonly send: (message: string) => void;
  readonly subscribe: (handler: (message: string) => void) => void;
  readonly unsubscribe: (handler: (message: string) => void) => void;
}

export interface LspDiagnostic {
  readonly severity?: number;
}

export interface EditorViewLike {
  readonly state: { readonly doc: { readonly lines: number; readonly length: number; toString(): string; line(n: number): { readonly from: number; readonly to: number; readonly length: number } } };
  readonly contentDOM: HTMLElement;
  readonly dom: HTMLElement;
  dispatch(spec: unknown): void;
  focus(): void;
  destroy(): void;
  /** CodeMirror's measure pass (run from its frame callback as `this.measure()`): reads the DOM, applies a pending scroll. */
  measure(flush?: boolean): void;
  /** The element that scrolls the editor's lines. */
  readonly scrollDOM: HTMLElement;
  /** The space above the first line, inside `scrollDOM`. */
  readonly documentPadding: { readonly top: number };
  /** The line (a wrapped line is one block) at a height from the top of the document. */
  lineBlockAtHeight(height: number): { readonly top: number; readonly bottom: number };
}

export interface PlaygroundWorkspace {
  readonly tlaView: EditorViewLike;
  readonly cfgView: EditorViewLike;
  readonly connect: (transport: LspTransport) => void;
  readonly disconnect: () => void;
  readonly isConnected: () => boolean;
  readonly getTla: () => string;
  readonly getCfg: () => string;
  readonly setDocs: (tla: string, cfg: string) => void;
  readonly setLiveHighlight: (payload: LiveStepPayload | null) => void;
}

export interface WorkspaceOptions {
  readonly tlaParent: HTMLElement;
  readonly cfgParent: HTMLElement;
  readonly initialTla: string;
  readonly initialCfg: string;
  readonly onTlaChange: () => void;
  readonly onCfgChange: () => void;
  readonly onRunCheck: () => void;
  readonly onRunCheckPlay: () => void;
  readonly onHoverAction: (name: string | null) => void;
  readonly onDiagnostics: (uri: string, diagnostics: ReadonlyArray<LspDiagnostic>) => void;
}

export interface TigerTlaEditor {
  readonly createPlaygroundWorkspace: (options: WorkspaceOptions) => PlaygroundWorkspace;
}

declare global {
  interface Window {
    TigerTlaEditor?: TigerTlaEditor;
  }
}

// ---------------------------------------------------------------------------
// Loading
// ---------------------------------------------------------------------------

/** What a reader sees when an editor asset does not load: no file or function name. */
export const WORKBENCH_LOAD_MESSAGE = "The editor could not be loaded";

/** `message` is the reader's sentence; `cause` holds the detail (which asset, what was wrong) for the console and the logs. */
export class WorkbenchAssetError extends Error {
  readonly asset: string;
  constructor(asset: string, detail: string, options?: { readonly cause?: unknown }) {
    super(WORKBENCH_LOAD_MESSAGE, { cause: new Error(`${asset}: ${detail}`, options) });
    this.asset = asset;
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

/** Runtime ES module import of a file served from site/public (never bundled). */
const importPublic = async (path: string): Promise<Record<string, unknown>> => {
  try {
    // Absolute URL on purpose: Vite dev rewrites root-relative dynamic imports
    // to `<path>?import`, which its public-dir middleware answers with a 500.
    const url = new URL(path, window.location.origin).href;
    const mod: unknown = await import(/* @vite-ignore */ url);
    if (!isRecord(mod)) throw new WorkbenchAssetError(path, "did not evaluate to a module namespace");
    return mod;
  } catch (error) {
    if (error instanceof WorkbenchAssetError) throw error;
    throw new WorkbenchAssetError(path, `could not be loaded (${error instanceof Error ? error.message : String(error)})`, {
      cause: error,
    });
  }
};

export const BUS_URL = "/bus.js";
export const VISUALIZER_URL = "/visualizer.js";
export const EDITOR_BUNDLE_URL = "/editor.bundle.js";

export const loadBusModule = async (): Promise<{ readonly createBus: () => Bus }> => {
  const mod = await importPublic(BUS_URL);
  if (typeof mod.createBus !== "function") throw new WorkbenchAssetError(BUS_URL, "createBus is not exported");
  return mod as unknown as { readonly createBus: () => Bus };
};

/** The graph's own stylesheet (synced from docs/ with /visualizer.js): its layout, the `.viz-sr` line, the svg's size. */
export const VISUALIZER_CSS_URL = "/visualizer.css";

/** What `loadStylesheet` needs of a document (a test passes its own). */
export interface StylesheetDocument {
  readonly head: { readonly appendChild: (node: HTMLLinkElement) => unknown };
  readonly createElement: (tag: "link") => HTMLLinkElement;
  readonly querySelector: (selector: string) => HTMLLinkElement | null;
}

/**
 * Links a stylesheet once and resolves when it has loaded (the graph is drawn styled); a sheet that is
 * already linked and loaded resolves at once. A sheet that cannot load rejects, and its link goes, so the
 * next boot tries again.
 */
export const loadStylesheet = (doc: StylesheetDocument, href: string): Promise<void> => {
  const existing = doc.querySelector(`link[rel="stylesheet"][href="${href}"]`);
  if (existing !== null && existing.sheet !== null) return Promise.resolve();
  const link = existing ?? Object.assign(doc.createElement("link"), { rel: "stylesheet", href });
  if (existing === null) doc.head.appendChild(link);
  return new Promise((resolve, reject) => {
    link.addEventListener("load", () => resolve(), { once: true });
    link.addEventListener(
      "error",
      () => {
        link.remove();
        reject(new WorkbenchAssetError(href, "the stylesheet did not load"));
      },
      { once: true },
    );
  });
};

/** /visualizer.js and its stylesheet, together: the graph is never drawn without its CSS. */
export const loadVisualizerModule = async (): Promise<VisualizerModule> => {
  const [mod] = await Promise.all([importPublic(VISUALIZER_URL), loadStylesheet(document, VISUALIZER_CSS_URL)]);
  if (typeof mod.createVisualizer !== "function" || typeof mod.modelFromWasmResult !== "function") {
    throw new WorkbenchAssetError(VISUALIZER_URL, "createVisualizer / modelFromWasmResult are not exported");
  }
  return mod as unknown as VisualizerModule;
};

let editorBundle: Promise<TigerTlaEditor> | null = null;

/** Injects `/editor.bundle.js` once per document (it defines `window.TigerTlaEditor`). */
export const loadEditorBundle = (): Promise<TigerTlaEditor> => {
  const ready = (): TigerTlaEditor | null => {
    const api = window.TigerTlaEditor;
    return api !== undefined && typeof api.createPlaygroundWorkspace === "function" ? api : null;
  };
  const existing = ready();
  if (existing !== null) return Promise.resolve(existing);
  if (editorBundle !== null) return editorBundle;
  const loading = new Promise<TigerTlaEditor>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = EDITOR_BUNDLE_URL;
    script.async = true;
    script.dataset.tigerEditor = "";
    script.addEventListener("load", () => {
      const api = ready();
      if (api === null) {
        reject(new WorkbenchAssetError(EDITOR_BUNDLE_URL, "loaded but did not define window.TigerTlaEditor.createPlaygroundWorkspace"));
      } else {
        resolve(api);
      }
    });
    script.addEventListener("error", () => {
      reject(new WorkbenchAssetError(EDITOR_BUNDLE_URL, "could not be downloaded"));
    });
    document.head.append(script);
  });
  // A failed load must be retryable on the next mount, not cached forever.
  editorBundle = loading.catch((error: unknown) => {
    editorBundle = null;
    document.querySelector("script[data-tiger-editor]")?.remove();
    throw error;
  });
  return editorBundle;
};

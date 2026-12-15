/**
 * The state graph: every state the checker found, laid out by distance
 * from the start (one row per step), with the path the studio is showing.
 * Client only; module scope is DOM-free.
 *
 * Reading it without color: the state showing now is filled ink; the
 * states on the path have a 2px outline and the edges between them are
 * 2px ink; the state that breaks the rule is filled red AND carries a
 * drawn cross. A text summary above ("12 states, 1 breaks the rule") and a
 * visually hidden list say the same in words.
 *
 * Keyboard: the drawing is a listbox and ONE tab stop. Arrow Left/Right move
 * along a row, Up/Down to the nearest state one step closer to or further
 * from the start, Home/End to the first/last; Enter or Space shows the focused
 * state (the toy and the spec follow). The focused node gets the standard
 * 2px ring. The drawing is 1:1 in CSS pixels and scrolls inside its own
 * labelled region, so nothing is shrunk below a usable size or clipped.
 */
import type { WasmCheckResult } from "../../../contracts.ts";
import { graphPartSkeletonHtml } from "../studioMarkup.ts";
import { html, r2, svg } from "./motion.ts";
import { actionMatches, parseStateText } from "./spec.ts";
import type { WalkStep } from "./trace.ts";

export interface StateGraphOptions {
  readonly result: WasmCheckResult | null;
  readonly walk: ReadonlyArray<WalkStep>;
  readonly cursor: number;
  readonly highlightedAction: string | null;
  /** Graph state that breaks the rule (last counterexample state), if any. */
  readonly violatedState: number | null;
  /** One plain sentence for a state (from the chapter's toy). */
  readonly describe: (values: Readonly<Record<string, string>>) => string;
  /** A short label drawn on the node. */
  readonly label: (values: Readonly<Record<string, string>>) => string;
  readonly onSelectState: (state: number) => void;
  readonly onHoverAction: (action: string | null) => void;
  /** Prefix for the element ids: the one the page's served markup used. Default: a fresh prefix. */
  readonly idBase?: string;
}

export interface StateGraphHandle {
  readonly update: (next: Partial<StateGraphOptions>) => void;
  /** How many states are drawn vs how many exist. */
  readonly coverage: () => { readonly shown: number; readonly total: number };
  readonly destroy: () => void;
}

export const MAX_NODES = 160;
const ROW_GAP = 72;
const COL_GAP = 16;
const NODE_H = 32;
const PAD = 24;
const CHAR_W = 7.8;
/** Room right of the widest row for the arcs of steps back toward the start. */
const BACK_ROOM = 40;

let instanceCounter = 0;

interface Placed {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly row: number;
  readonly label: string;
}

interface Layout {
  readonly nodes: ReadonlyArray<Placed>;
  readonly byId: ReadonlyMap<number, Placed>;
  readonly rows: ReadonlyArray<ReadonlyArray<Placed>>;
  readonly width: number;
  readonly height: number;
}

/** Which states to draw: the walk first, then the rest in id order, up to MAX_NODES. */
export const chooseStates = (stateCount: number, keep: ReadonlySet<number>): ReadonlyArray<number> => {
  const chosen = [...keep].filter((id) => id >= 0 && id < stateCount);
  for (let id = 0; id < stateCount && chosen.length < MAX_NODES; id += 1) if (!keep.has(id)) chosen.push(id);
  return chosen;
};

const layoutGraph = (result: WasmCheckResult, keep: ReadonlySet<number>, label: (id: number) => string): Layout => {
  const graph = result.graph;
  if (graph === undefined) return { nodes: [], byId: new Map(), rows: [], width: 0, height: 0 };
  const byLevel = new Map<number, Array<number>>();
  for (const id of chooseStates(graph.state_count, keep)) {
    const level = graph.level[id] ?? 1;
    const bucket = byLevel.get(level) ?? [];
    bucket.push(id);
    byLevel.set(level, bucket);
  }
  const levels = [...byLevel.keys()].sort((a, b) => a - b);
  const widthOf = (text: string): number => Math.max(48, Math.ceil(text.length * CHAR_W) + 20);
  const rowWidths = levels.map((level) => {
    const bucket = byLevel.get(level) ?? [];
    return bucket.reduce((sum, id) => sum + widthOf(label(id)), 0) + Math.max(0, bucket.length - 1) * COL_GAP;
  });
  const width = Math.max(240, PAD * 2 + Math.max(0, ...rowWidths));
  const nodes: Array<Placed> = [];
  const rows: Array<Array<Placed>> = [];
  levels.forEach((level, row) => {
    const bucket = (byLevel.get(level) ?? []).sort((a, b) => a - b);
    let x = (width - (rowWidths[row] ?? 0)) / 2;
    const placed: Array<Placed> = [];
    for (const id of bucket) {
      const text = label(id);
      const w = widthOf(text);
      const node = { id, x, y: PAD + row * ROW_GAP, w, row, label: text };
      placed.push(node);
      nodes.push(node);
      x += w + COL_GAP;
    }
    rows.push(placed);
  });
  const height = PAD * 2 + Math.max(0, levels.length - 1) * ROW_GAP + NODE_H;
  return { nodes, byId: new Map(nodes.map((node) => [node.id, node])), rows, width: width + BACK_ROOM, height };
};

const edgePath = (a: Placed, b: Placed): string => {
  if (a.id === b.id) {
    const x = a.x + a.w;
    const y = a.y + NODE_H / 2;
    return `M ${r2(x)} ${r2(y - 8)} C ${r2(x + 26)} ${r2(y - 22)}, ${r2(x + 26)} ${r2(y + 22)}, ${r2(x)} ${r2(y + 8)}`;
  }
  const ax = a.x + a.w / 2;
  const bx = b.x + b.w / 2;
  if (b.row === a.row + 1) return `M ${r2(ax)} ${r2(a.y + NODE_H)} L ${r2(bx)} ${r2(b.y - 4)}`;
  if (b.row < a.row) {
    // A step back toward the start leaves and enters on the right side, as one arc, so it never
    // runs through a node (BACK_ROOM keeps the arc inside the drawing).
    const sx = a.x + a.w;
    const ex = b.x + b.w + 4;
    const reach = Math.max(sx, ex) + Math.min(BACK_ROOM - 4, 16 + (a.row - b.row) * 8);
    return `M ${r2(sx)} ${r2(a.y + NODE_H / 2)} C ${r2(reach)} ${r2(a.y + NODE_H / 2)}, ${r2(reach)} ${r2(b.y + NODE_H / 2)}, ${r2(ex)} ${r2(b.y + NODE_H / 2)}`;
  }
  if (b.row === a.row) {
    // Along a row: an arc over the top.
    return `M ${r2(ax)} ${r2(a.y)} C ${r2(ax)} ${r2(a.y - 26)}, ${r2(bx)} ${r2(b.y - 26)}, ${r2(bx)} ${r2(b.y - 4)}`;
  }
  // Down more than one row: bow out to the side so it does not run through the rows between.
  const bow = 40 + (b.row - a.row) * 10;
  const side = bx >= ax ? 1 : -1;
  return `M ${r2(ax)} ${r2(a.y + NODE_H)} C ${r2(ax + side * bow)} ${r2(a.y + NODE_H + 30)}, ${r2(bx + side * bow)} ${r2(b.y - 34)}, ${r2(bx)} ${r2(b.y - 4)}`;
};

/** The summary line under the graph heading: "12 states, 1 breaks the rule." */
export const graphSummary = (result: WasmCheckResult | null, shown: number): string => {
  if (result === null) return "";
  const total = result.graph?.state_count ?? result.distinct ?? 0;
  const count = `${total} ${total === 1 ? "state" : "states"}`;
  const tail =
    result.status === "ok"
      ? "none breaks the rule"
      : result.status === "deadlock"
        ? "1 where nothing more can happen"
        : result.status === "property"
          ? "the marked path can repeat forever"
          : "1 breaks the rule";
  const partial = shown < total ? ` The drawing shows ${shown} of them.` : "";
  return `${count}, ${tail}.${partial}`;
};

export const mountStateGraph = (host: HTMLElement, options: StateGraphOptions): StateGraphHandle => {
  instanceCounter += 1;
  const uid = options.idBase ?? `learn-graph-${instanceCounter}`;
  let current = options;
  let renderedResult: WasmCheckResult | null | undefined;
  let renderedKeep = "";
  let layout: Layout = { nodes: [], byId: new Map(), rows: [], width: 0, height: 0 };
  let edgeEls: Array<{ readonly el: SVGPathElement; readonly from: number; readonly to: number; readonly action: string }> = [];
  let nodeEls = new Map<number, SVGGElement>();
  let labelEls = new Map<number, SVGTextElement>();
  let listItems = new Map<number, { readonly el: HTMLLIElement; readonly base: string }>();
  let rovingId = -1;
  let destroyed = false;

  // The skeleton is what the Worker filled the host with (studioMarkup.ts): adopt it, or write it after a
  // client navigation (the same string, so nothing moves).
  if (host.querySelector(".lg-svg") === null) host.innerHTML = graphPartSkeletonHtml(uid);
  const part = <T extends Element>(selector: string): T => {
    const node = host.querySelector<T>(selector);
    if (node === null) throw new Error(`[tiger-tla learn] the state graph's markup has no ${selector}`);
    return node;
  };
  const summary = part<HTMLElement>(".lg-summary");
  const root = part<SVGSVGElement>(".lg-svg");
  const scroll = part<HTMLElement>(".lg-scroll");
  const empty = part<HTMLElement>(".lg-empty");
  const list = part<HTMLOListElement>(".lg-list");

  const valuesOf = (id: number): Readonly<Record<string, string>> => parseStateText(current.result?.states_text?.[id] ?? "");

  const build = (): void => {
    const result = current.result;
    renderedResult = result;
    edgeEls = [];
    nodeEls = new Map();
    labelEls = new Map();
    listItems = new Map();
    root.replaceChildren();
    list.replaceChildren();
    const graph = result?.graph;
    if (result === null || graph === undefined || graph.state_count === 0) {
      layout = { nodes: [], byId: new Map(), rows: [], width: 0, height: 0 };
      scroll.hidden = true;
      // Before the first check the studio's verdict line says so; only a result without a graph needs words here.
      empty.hidden = result === null;
      empty.textContent = result === null ? "" : `No graph: the checker stopped with ${result.status.replace(/_/g, " ")}${result.message === undefined ? "" : ` (${result.message})`}.`;
      summary.textContent = "";
      return;
    }
    scroll.hidden = false;
    empty.hidden = true;
    const keep = new Set(current.walk.map((step) => step.state));
    renderedKeep = [...keep].sort((a, b) => a - b).join(",");
    for (const id of graph.init_indices) keep.add(id);
    const labelOf = (id: number): string => current.label(valuesOf(id));
    layout = layoutGraph(result, keep, labelOf);
    root.setAttribute("viewBox", `0 0 ${layout.width} ${layout.height}`);
    root.setAttribute("width", String(layout.width));
    root.setAttribute("height", String(layout.height));

    const marker = (id: string, cls: string): SVGMarkerElement =>
      svg("marker", { id, viewBox: "0 0 10 10", refX: 9, refY: 5, markerWidth: 7, markerHeight: 7, orient: "auto-start-reverse", class: cls }, svg("path", { d: "M 0 1 L 9 5 L 0 9" }));
    root.append(svg("defs", {}, marker(`${uid}-arrow`, "lg-marker"), marker(`${uid}-arrow-path`, "lg-marker lg-marker--path")));

    const edgeLayer = svg("g", { class: "lg-edges", "aria-hidden": "true" });
    const nodeLayer = svg("g", { role: "presentation" });
    const labelLayer = svg("g", { class: "lg-labels", "aria-hidden": "true" });
    root.append(edgeLayer, nodeLayer, labelLayer);

    for (const a of layout.nodes) {
      const start = graph.offsets[a.id] ?? 0;
      const stop = graph.offsets[a.id + 1] ?? start;
      for (let edge = start; edge < stop; edge += 1) {
        const to = graph.edges[edge];
        if (to === undefined) continue;
        const b = layout.byId.get(to);
        if (b === undefined) continue;
        const action = result.actions?.[graph.edge_acts[edge] ?? -1] ?? "?";
        const path = svg("path", { class: "lg-edge", d: edgePath(a, b), "data-action": action, "marker-end": `url(#${uid}-arrow)` });
        edgeLayer.append(path);
        edgeEls.push({ el: path, from: a.id, to, action });
      }
    }

    layout.nodes.forEach((node, index) => {
      const values = valuesOf(node.id);
      const isInit = graph.init_indices.includes(node.id);
      const sentence = current.describe(values);
      const name = `State ${index + 1}${isInit ? ", the start" : ""}, ${graph.level[node.id] === undefined ? "" : `${(graph.level[node.id] ?? 1) - 1} ${(graph.level[node.id] ?? 1) - 1 === 1 ? "step" : "steps"} from the start`}: ${sentence}`;
      const group = svg(
        "g",
        { class: "lg-node", id: `${uid}-state-${node.id}`, role: "option", tabindex: -1, "aria-label": name, "aria-selected": "false", "data-state": node.id, transform: `translate(${r2(node.x)} ${r2(node.y)})` },
        svg("rect", { class: "lg-ring", x: -4, y: -4, width: node.w + 8, height: NODE_H + 8 }),
        svg("rect", { class: "lg-box", width: node.w, height: NODE_H }),
        svg("path", { class: "lg-cross", d: `M ${node.w - 10} 3 l 7 7 m 0 -7 l -7 7` }),
      );
      nodeLayer.append(group);
      nodeEls.set(node.id, group);
      const text = svg("text", { class: "lg-label", x: r2(node.x + node.w / 2), y: r2(node.y + NODE_H / 2 + 4.5), "text-anchor": "middle" }, node.label);
      labelLayer.append(text);
      labelEls.set(node.id, text);
      const item = html("li", {}, name);
      list.append(item);
      listItems.set(node.id, { el: item, base: name });
    });
    rovingId = -1;
  };

  const paint = (): void => {
    const walk = current.walk;
    const cursor = current.cursor;
    const pathEdges = new Set<string>();
    const onPath = new Set<number>();
    walk.forEach((step, index) => {
      if (index > cursor) return;
      onPath.add(step.state);
      const prev = walk[index - 1];
      if (prev !== undefined) pathEdges.add(`${prev.state}>${step.state}`);
    });
    const hot = current.highlightedAction;
    for (const edge of edgeEls) {
      const isHot = hot !== null && hot !== "" && actionMatches(edge.action, hot);
      const isPath = pathEdges.has(`${edge.from}>${edge.to}`);
      edge.el.dataset.hot = isHot ? "true" : "false";
      edge.el.dataset.path = isPath ? "true" : "false";
      edge.el.setAttribute("marker-end", `url(#${uid}-arrow${isHot || isPath ? "-path" : ""})`);
    }
    const currentState = walk[cursor]?.state ?? -1;
    for (const [id, node] of nodeEls) {
      const violated = id === current.violatedState;
      node.dataset.current = id === currentState ? "true" : "false";
      node.dataset.path = onPath.has(id) ? "true" : "false";
      node.dataset.violated = violated ? "true" : "false";
      node.setAttribute("aria-selected", id === currentState ? "true" : "false");
      const text = labelEls.get(id);
      if (text !== undefined) {
        text.dataset.current = node.dataset.current;
        text.dataset.violated = node.dataset.violated;
      }
    }
    for (const [id, item] of listItems) {
      item.el.textContent = `${item.base}${id === current.violatedState ? " This one breaks the rule." : ""}${id === currentState ? " Showing now." : ""}`;
    }
    // One tab stop: the state showing now, else the start.
    const focusable = nodeEls.has(rovingId) ? rovingId : nodeEls.has(currentState) ? currentState : (layout.nodes[0]?.id ?? -1);
    setRoving(focusable, false);
    summary.textContent = graphSummary(current.result, layout.nodes.length);
  };

  const setRoving = (id: number, focus: boolean): void => {
    if (!nodeEls.has(id)) return;
    rovingId = id;
    for (const [nodeId, node] of nodeEls) {
      node.setAttribute("tabindex", nodeId === id ? "0" : "-1");
      // Keyboard focus ring: drawn from this attribute, not only from :focus-visible, which browsers
      // decide by their own heuristics (synthetic or scripted focus after a key press may not match).
      if (nodeId !== id) node.removeAttribute("data-ring");
    }
    if (focus) {
      const node = nodeEls.get(id);
      node?.setAttribute("data-ring", "true");
      node?.focus();
      node?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
    }
  };

  const neighbor = (id: number, key: string): number | null => {
    const node = layout.byId.get(id);
    if (node === undefined) return null;
    const row = layout.rows[node.row] ?? [];
    const index = row.findIndex((entry) => entry.id === id);
    const nearestIn = (target: ReadonlyArray<Placed> | undefined): number | null => {
      if (target === undefined || target.length === 0) return null;
      const centre = node.x + node.w / 2;
      return [...target].sort((a, b) => Math.abs(a.x + a.w / 2 - centre) - Math.abs(b.x + b.w / 2 - centre))[0]?.id ?? null;
    };
    switch (key) {
      case "ArrowRight":
        return row[index + 1]?.id ?? null;
      case "ArrowLeft":
        return row[index - 1]?.id ?? null;
      case "ArrowDown":
        return nearestIn(layout.rows[node.row + 1]);
      case "ArrowUp":
        return nearestIn(layout.rows[node.row - 1]);
      case "Home":
        return layout.nodes[0]?.id ?? null;
      case "End":
        return layout.nodes[layout.nodes.length - 1]?.id ?? null;
      default:
        return null;
    }
  };

  const stateOf = (event: Event): number | null => {
    const node = event.target instanceof Element ? event.target.closest<SVGGElement>(".lg-node") : null;
    const raw = node?.dataset.state;
    return raw === undefined ? null : Number(raw);
  };

  // Focus leaves a node (Tab away, click elsewhere): its ring goes with it.
  const onFocusOut = (event: FocusEvent): void => {
    const node = event.target instanceof Element ? event.target.closest<SVGGElement>(".lg-node") : null;
    node?.removeAttribute("data-ring");
  };
  const onClick = (event: MouseEvent): void => {
    const state = stateOf(event);
    if (state === null) return;
    nodeEls.get(state)?.removeAttribute("data-ring"); // a mouse click shows no ring
    setRoving(state, false);
    current.onSelectState(state);
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    const state = stateOf(event);
    if (state === null) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      current.onSelectState(state);
      setRoving(state, true);
      return;
    }
    const next = neighbor(state, event.key);
    if (next === null) return;
    event.preventDefault();
    setRoving(next, true);
  };
  let hovered: string | null = null;
  const onPointerOver = (event: PointerEvent): void => {
    const edge = event.target instanceof Element ? event.target.closest<SVGPathElement>(".lg-edge") : null;
    const action = edge?.dataset.action ?? null;
    if (action === hovered) return;
    hovered = action;
    current.onHoverAction(action);
  };
  const onPointerLeave = (): void => {
    if (hovered === null) return;
    hovered = null;
    current.onHoverAction(null);
  };
  root.addEventListener("click", onClick);
  root.addEventListener("keydown", onKeyDown);
  root.addEventListener("focusout", onFocusOut);
  root.addEventListener("pointerover", onPointerOver);
  root.addEventListener("pointerleave", onPointerLeave);

  build();
  paint();

  return {
    update: (next) => {
      if (destroyed) return;
      current = { ...current, ...next };
      const keep = [...new Set(current.walk.map((step) => step.state))].sort((a, b) => a - b).join(",");
      const graph = current.result?.graph;
      const walkOutside = graph !== undefined && graph.state_count > MAX_NODES && keep !== renderedKeep;
      if (current.result !== renderedResult || walkOutside) {
        const hadFocus = root.contains(document.activeElement);
        build();
        paint();
        if (hadFocus) setRoving(rovingId, true);
        return;
      }
      paint();
    },
    coverage: () => ({ shown: layout.nodes.length, total: current.result?.graph?.state_count ?? 0 }),
    destroy: () => {
      if (destroyed) return;
      destroyed = true;
      root.removeEventListener("click", onClick);
      root.removeEventListener("keydown", onKeyDown);
      root.removeEventListener("focusout", onFocusOut);
      root.removeEventListener("pointerover", onPointerOver);
      root.removeEventListener("pointerleave", onPointerLeave);
      host.replaceChildren();
    },
  };
};

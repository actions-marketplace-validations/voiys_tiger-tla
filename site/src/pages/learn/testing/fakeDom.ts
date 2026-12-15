/**
 * A minimal fake DOM for mounting the Learn toys and the state graph under
 * `bun test` (the repo has no DOM library, and none is added for this). It
 * implements only what those widgets use, and it COUNTS: every listener added
 * and removed (on elements, window, document and media queries), every timer
 * and animation frame scheduled and cleared, so a test can prove a widget
 * leaves nothing behind after `destroy()`.
 *
 *   const dom = installFakeDom();   // in beforeAll
 *   ...mount, click, destroy...
 *   expect(dom.leaks()).toEqual({ listeners: 0, timers: 0, frames: 0 });
 *   dom.uninstall();                // in afterAll
 *
 * Selectors: compound only (`tag`, `.class`, `#id`, `[attr]`, `[attr="v"]`,
 * comma lists), which is all the widgets query.
 */

type Listener = (event: FakeEvent) => void;

export interface FakeEvent {
  readonly type: string;
  target: FakeElement | null;
  readonly key?: string;
  readonly metaKey?: boolean;
  readonly ctrlKey?: boolean;
  readonly relatedTarget?: FakeElement | null;
  defaultPrevented: boolean;
  preventDefault: () => void;
}

let listenerBalance = 0;

class FakeTarget {
  readonly listeners = new Map<string, Set<Listener>>();
  addEventListener(type: string, listener: Listener): void {
    const set = this.listeners.get(type) ?? new Set();
    if (!set.has(listener)) listenerBalance += 1;
    set.add(listener);
    this.listeners.set(type, set);
  }
  removeEventListener(type: string, listener: Listener): void {
    const set = this.listeners.get(type);
    if (set?.delete(listener) === true) listenerBalance -= 1;
  }
}

const SVG_NS = "http://www.w3.org/2000/svg";

const camelToData = (key: string): string => `data-${key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`;

interface SimpleSelector {
  readonly tag: string | null;
  readonly classes: ReadonlyArray<string>;
  readonly id: string | null;
  readonly attrs: ReadonlyArray<{ readonly name: string; readonly value: string | null }>;
}

const parseSelector = (selector: string): ReadonlyArray<SimpleSelector> =>
  selector.split(",").map((raw) => {
    const text = raw.trim();
    if (/[\s>+~:]/.test(text.replace(/\[[^\]]*\]/g, ""))) throw new Error(`[fakeDom] unsupported selector "${text}"`);
    const tag = /^[a-zA-Z][\w-]*/.exec(text)?.[0] ?? null;
    const classes = [...text.replace(/\[[^\]]*\]/g, "").matchAll(/\.([\w-]+)/g)].map((m) => m[1] ?? "");
    const id = /#([\w-]+)/.exec(text.replace(/\[[^\]]*\]/g, ""))?.[1] ?? null;
    const attrs = [...text.matchAll(/\[([\w-]+)(?:="([^"]*)")?\]/g)].map((m) => ({ name: m[1] ?? "", value: m[2] ?? null }));
    return { tag, classes, id, attrs };
  });

let documentRef: FakeDocument | null = null;

export class FakeElement extends FakeTarget {
  readonly tagName: string;
  readonly namespaceURI: string;
  readonly attributes = new Map<string, string>();
  childNodes: Array<FakeElement | FakeText> = [];
  parentNode: FakeElement | null = null;
  readonly style: Record<string, string> & { setProperty: (name: string, value: string) => void };
  readonly dataset: Record<string, string | undefined>;
  value = "";
  rows = 0;
  scrollTop = 0;
  readonly clientHeight = 0;
  readonly offsetTop = 0;
  readonly offsetHeight = 0;

  constructor(tag: string, ns: string) {
    super();
    this.tagName = tag.toUpperCase();
    this.namespaceURI = ns;
    const styles: Record<string, string> = {};
    this.style = Object.assign(styles, { setProperty: (name: string, value: string) => void (styles[name] = value) });
    this.dataset = new Proxy({} as Record<string, string | undefined>, {
      get: (_t, key: string) => this.attributes.get(camelToData(key)),
      set: (_t, key: string, value: string) => {
        this.attributes.set(camelToData(key), String(value));
        return true;
      },
      deleteProperty: (_t, key: string) => this.attributes.delete(camelToData(key)),
    });
  }

  get children(): ReadonlyArray<FakeElement> {
    return this.childNodes.filter((node): node is FakeElement => node instanceof FakeElement);
  }
  get firstElementChild(): FakeElement | null {
    return this.children[0] ?? null;
  }
  get lastElementChild(): FakeElement | null {
    return this.children[this.children.length - 1] ?? null;
  }
  get parentElement(): FakeElement | null {
    return this.parentNode;
  }

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, String(value));
  }
  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }
  removeAttribute(name: string): void {
    this.attributes.delete(name);
  }
  hasAttribute(name: string): boolean {
    return this.attributes.has(name);
  }

  get id(): string {
    return this.getAttribute("id") ?? "";
  }
  get className(): string {
    return this.getAttribute("class") ?? "";
  }
  set className(value: string) {
    this.setAttribute("class", value);
  }
  get classList(): { add: (...names: Array<string>) => void; remove: (...names: Array<string>) => void; contains: (name: string) => boolean } {
    const list = (): Array<string> => this.className.split(/\s+/).filter((name) => name !== "");
    return {
      add: (...names) => (this.className = [...new Set([...list(), ...names])].join(" ")),
      remove: (...names) => (this.className = list().filter((name) => !names.includes(name)).join(" ")),
      contains: (name) => list().includes(name),
    };
  }
  get hidden(): boolean {
    return this.hasAttribute("hidden");
  }
  set hidden(value: boolean) {
    if (value) this.setAttribute("hidden", "");
    else this.removeAttribute("hidden");
  }
  get disabled(): boolean {
    return this.hasAttribute("disabled");
  }
  set disabled(value: boolean) {
    if (value) this.setAttribute("disabled", "");
    else this.removeAttribute("disabled");
  }
  get tabIndex(): number {
    return Number(this.getAttribute("tabindex") ?? (this.tagName === "BUTTON" ? 0 : -1));
  }
  set tabIndex(value: number) {
    this.setAttribute("tabindex", String(value));
  }
  set type(value: string) {
    this.setAttribute("type", value);
  }

  get textContent(): string {
    return this.childNodes.map((node) => node.textContent).join("");
  }
  set textContent(value: string) {
    this.replaceChildren(value);
  }
  set innerHTML(_value: string) {
    throw new Error("[fakeDom] innerHTML is not supported (render through the DOM helpers)");
  }

  private adopt(node: FakeElement | FakeText | string): FakeElement | FakeText {
    const child = typeof node === "string" ? new FakeText(node) : node;
    if (child instanceof FakeElement) {
      child.parentNode?.removeChildNode(child);
      child.parentNode = this;
    }
    return child;
  }
  removeChildNode(child: FakeElement | FakeText): void {
    this.childNodes = this.childNodes.filter((node) => node !== child);
    if (child instanceof FakeElement) child.parentNode = null;
  }
  append(...nodes: Array<FakeElement | FakeText | string>): void {
    for (const node of nodes) this.childNodes.push(this.adopt(node));
  }
  appendChild(node: FakeElement): FakeElement {
    this.append(node);
    return node;
  }
  prepend(...nodes: Array<FakeElement | FakeText | string>): void {
    this.childNodes.unshift(...nodes.map((node) => this.adopt(node)));
  }
  replaceChildren(...nodes: Array<FakeElement | FakeText | string>): void {
    for (const node of this.childNodes) if (node instanceof FakeElement) node.parentNode = null;
    this.childNodes = [];
    this.append(...nodes);
  }
  remove(): void {
    this.parentNode?.removeChildNode(this);
  }
  contains(node: unknown): boolean {
    for (let current = node instanceof FakeElement ? node : null; current !== null; current = current.parentNode) if (current === this) return true;
    return false;
  }

  matches(selector: string): boolean {
    return parseSelector(selector).some((s) => {
      if (s.tag !== null && s.tag.toUpperCase() !== this.tagName) return false;
      if (s.id !== null && this.id !== s.id) return false;
      const classes = this.className.split(/\s+/);
      if (!s.classes.every((name) => classes.includes(name))) return false;
      return s.attrs.every((attr) => (attr.value === null ? this.hasAttribute(attr.name) : this.getAttribute(attr.name) === attr.value));
    });
  }
  closest<T = FakeElement>(selector: string): T | null {
    for (let current: FakeElement | null = this; current !== null; current = current.parentNode) if (current.matches(selector)) return current as T;
    return null;
  }
  querySelectorAll<T = FakeElement>(selector: string): Array<T> {
    const out: Array<FakeElement> = [];
    const visit = (node: FakeElement): void => {
      for (const child of node.children) {
        if (child.matches(selector)) out.push(child);
        visit(child);
      }
    };
    visit(this);
    return out as Array<T>;
  }
  querySelector<T = FakeElement>(selector: string): T | null {
    return (this.querySelectorAll<T>(selector)[0] ?? null) as T | null;
  }

  focus(): void {
    if (documentRef !== null) documentRef.activeElement = this;
  }
  blur(): void {
    if (documentRef !== null && documentRef.activeElement === this) documentRef.activeElement = null;
  }
  scrollIntoView(): void {}
  scrollTo(): void {}
}

export class FakeText {
  constructor(readonly textContent: string) {}
}

class FakeDocument extends FakeTarget {
  activeElement: FakeElement | null = null;
  readonly body = new FakeElement("body", "");
  createElement(tag: string): FakeElement {
    return new FakeElement(tag, "http://www.w3.org/1999/xhtml");
  }
  createElementNS(ns: string, tag: string): FakeElement {
    return new FakeElement(tag, ns === SVG_NS ? SVG_NS : ns);
  }
}

export interface FakeDom {
  readonly document: FakeDocument;
  /** Fires an event at `target` and bubbles it to the root. */
  readonly dispatch: (target: FakeElement, type: string, init?: Partial<FakeEvent>) => FakeEvent;
  /** Clicks a button (skipped by real browsers when disabled; here the widget's own guard decides). */
  readonly click: (target: FakeElement) => void;
  /** Runs pending animation frames (up to `rounds` rounds). */
  readonly runFrames: (rounds?: number) => void;
  /** Listeners not removed, timers not cleared or fired, frames not cancelled or run. */
  readonly leaks: () => { readonly listeners: number; readonly timers: number; readonly frames: number };
  readonly uninstall: () => void;
}

const GLOBAL_NAMES = ["window", "document", "Element", "HTMLElement", "SVGElement", "Node", "requestAnimationFrame", "cancelAnimationFrame"] as const;

export const installFakeDom = (): FakeDom => {
  const g = globalThis as Record<string, unknown>;
  for (const name of ["window", "document"]) if (g[name] !== undefined) throw new Error(`[fakeDom] global ${name} already exists`);
  listenerBalance = 0;
  const document = new FakeDocument();
  documentRef = document;
  const frames = new Map<number, (now: number) => void>();
  let frameId = 0;
  const timers = new Set<unknown>();
  const real = { setTimeout: g.setTimeout, clearTimeout: g.clearTimeout, setInterval: g.setInterval, clearInterval: g.clearInterval } as {
    setTimeout: typeof setTimeout;
    clearTimeout: typeof clearTimeout;
    setInterval: typeof setInterval;
    clearInterval: typeof clearInterval;
  };
  const media = new FakeTarget();
  const mediaQuery = Object.assign(media, { matches: false, media: "(prefers-reduced-motion: reduce)" });
  const window = Object.assign(new FakeTarget(), {
    document,
    matchMedia: () => mediaQuery,
    requestAnimationFrame: (callback: (now: number) => void): number => {
      frameId += 1;
      frames.set(frameId, callback);
      return frameId;
    },
    cancelAnimationFrame: (id: number): void => void frames.delete(id),
  });
  g.window = window;
  g.document = document;
  g.Element = FakeElement;
  g.HTMLElement = FakeElement;
  g.SVGElement = FakeElement;
  g.Node = FakeElement;
  g.requestAnimationFrame = window.requestAnimationFrame;
  g.cancelAnimationFrame = window.cancelAnimationFrame;
  g.setTimeout = ((callback: () => void, ms?: number) => {
    const id: unknown = real.setTimeout(() => {
      timers.delete(id);
      callback();
    }, ms);
    timers.add(id);
    return id;
  }) as typeof setTimeout;
  g.clearTimeout = ((id: unknown) => {
    timers.delete(id);
    real.clearTimeout(id as ReturnType<typeof setTimeout>);
  }) as typeof clearTimeout;
  g.setInterval = ((callback: () => void, ms?: number) => {
    const id: unknown = real.setInterval(callback, ms);
    timers.add(id);
    return id;
  }) as typeof setInterval;
  g.clearInterval = ((id: unknown) => {
    timers.delete(id);
    real.clearInterval(id as ReturnType<typeof setInterval>);
  }) as typeof clearInterval;

  const dispatch = (target: FakeElement, type: string, init: Partial<FakeEvent> = {}): FakeEvent => {
    const event: FakeEvent = {
      type,
      target,
      defaultPrevented: false,
      preventDefault: () => {
        event.defaultPrevented = true;
      },
      ...init,
    };
    for (let node: FakeElement | null = target; node !== null; node = node.parentNode) {
      for (const listener of [...(node.listeners.get(type) ?? [])]) listener(event);
    }
    return event;
  };

  return {
    document,
    dispatch,
    click: (target) => void dispatch(target, "click"),
    runFrames: (rounds = 30) => {
      for (let round = 0; round < rounds && frames.size > 0; round += 1) {
        const batch = [...frames.entries()];
        frames.clear();
        for (const [, callback] of batch) callback(round * 16);
      }
    },
    leaks: () => ({ listeners: listenerBalance, timers: timers.size, frames: frames.size }),
    uninstall: () => {
      for (const id of timers) real.clearTimeout(id as ReturnType<typeof setTimeout>);
      for (const id of timers) real.clearInterval(id as ReturnType<typeof setInterval>);
      timers.clear();
      frames.clear();
      for (const name of GLOBAL_NAMES) delete g[name];
      g.setTimeout = real.setTimeout;
      g.clearTimeout = real.clearTimeout;
      g.setInterval = real.setInterval;
      g.clearInterval = real.clearInterval;
      documentRef = null;
    },
  };
};

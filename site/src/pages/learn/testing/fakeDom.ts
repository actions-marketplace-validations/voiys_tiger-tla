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
  /** Fires `event` here and, for an element and a bubbling event, on every ancestor. */
  dispatchEvent(event: { readonly type: string; readonly bubbles?: boolean }): boolean {
    const wrapped: FakeEvent = { type: event.type, target: this instanceof FakeElement ? this : null, defaultPrevented: false, preventDefault: () => (wrapped.defaultPrevented = true) };
    for (let node: FakeTarget | null = this; node !== null; node = node instanceof FakeElement && event.bubbles === true ? node.parentNode : null) {
      for (const listener of [...(node.listeners.get(event.type) ?? [])]) listener(wrapped);
    }
    return !wrapped.defaultPrevented;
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

  /** The tag as created (SVG tag names keep their case). */
  readonly localName: string;

  constructor(tag: string, ns: string) {
    super();
    this.localName = tag;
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
      deleteProperty: (_t, key: string) => {
        this.attributes.delete(camelToData(key));
        return true;
      },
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
  /** Parses the kit's own well-formed markup (what `HtmlServer.renderToHtml` writes); throws on anything else. */
  set innerHTML(value: string) {
    this.replaceChildren(...parseHtml(value, this.namespaceURI));
  }
  get innerHTML(): string {
    return this.childNodes.map(outerHtml).join("");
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

const escapeText = (value: string): string => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const escapeAttr = (value: string): string => escapeText(value).replace(/"/g, "&quot;");
const kebab = (name: string): string => name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

/**
 * The element as HTML, the way a browser's `outerHTML` would write it (attributes in the order they
 * were set; `style` from the style object's properties after any `style` attribute). Used to render
 * a toy's first frame for the Worker.
 */
export const outerHtml = (node: FakeElement | FakeText): string => {
  if (node instanceof FakeText) return escapeText(node.textContent);
  const styleProps = Object.entries(node.style)
    .filter(([name, value]) => name !== "setProperty" && typeof value === "string" && value !== "")
    .map(([name, value]) => `${kebab(name)}:${value}`);
  const attrs: Array<string> = [];
  for (const [name, value] of node.attributes) {
    if (name === "style") continue;
    attrs.push(` ${name}="${escapeAttr(value)}"`);
  }
  const style = [node.attributes.get("style"), ...styleProps].filter((part): part is string => part !== undefined && part !== "").join(";");
  if (style !== "") attrs.push(` style="${escapeAttr(style)}"`);
  if (VOID.has(node.localName)) return `<${node.localName}${attrs.join("")}>`;
  return `<${node.localName}${attrs.join("")}>${node.childNodes.map(outerHtml).join("")}</${node.localName}>`;
};

const VOID = new Set(["input", "br", "hr", "wbr", "img", "meta", "link"]);
const decode = (value: string): string =>
  value.replace(/&(amp|lt|gt|quot|#39);/g, (_m, name: string) => ({ amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'" })[name] ?? "");

/**
 * A strict parser for well-formed markup: start tags with quoted or bare boolean attributes, end
 * tags that close the open element, text with the five escapes. `<svg>` and everything in it get the
 * SVG namespace, like the HTML parser does.
 */
const parseHtml = (source: string, ns: string): Array<FakeElement | FakeText> => {
  const root = new FakeElement("#root", ns);
  const stack: Array<FakeElement> = [root];
  const token = /<\/([a-zA-Z][\w-]*)\s*>|<([a-zA-Z][\w-]*)((?:\s+[\w:-]+(?:="[^"]*")?)*)\s*\/?>|([^<]+)/gy;
  let match: RegExpExecArray | null;
  let at = 0;
  while (at < source.length) {
    token.lastIndex = at;
    match = token.exec(source);
    if (match === null) throw new Error(`[fakeDom] cannot parse markup at ${at}: ${source.slice(at, at + 40)}`);
    at = token.lastIndex;
    const parent = stack[stack.length - 1] as FakeElement;
    const [, close, open, attrs, text] = match;
    if (text !== undefined) {
      parent.append(new FakeText(decode(text)));
    } else if (close !== undefined) {
      if (parent.localName !== close || stack.length === 1) throw new Error(`[fakeDom] </${close}> closes <${parent.localName}>`);
      stack.pop();
    } else if (open !== undefined) {
      const childNs = open === "svg" || parent.namespaceURI === SVG_NS ? SVG_NS : "http://www.w3.org/1999/xhtml";
      const node = new FakeElement(open, childNs);
      for (const attr of (attrs ?? "").matchAll(/([\w:-]+)(?:="([^"]*)")?/g)) node.setAttribute(attr[1] ?? "", decode(attr[2] ?? ""));
      if (open === "textarea") node.value = "";
      parent.append(node);
      if (!VOID.has(open)) stack.push(node);
    }
  }
  if (stack.length !== 1) throw new Error(`[fakeDom] unclosed <${(stack[stack.length - 1] as FakeElement).localName}>`);
  for (const node of root.querySelectorAll("textarea")) node.value = node.textContent;
  const children = [...root.childNodes];
  root.replaceChildren();
  return children;
};

class FakeDocument extends FakeTarget {
  activeElement: FakeElement | null = null;
  readonly body = new FakeElement("body", "");
  createElement(tag: string): FakeElement {
    return new FakeElement(tag, "http://www.w3.org/1999/xhtml");
  }
  createElementNS(ns: string, tag: string): FakeElement {
    return new FakeElement(tag, ns === SVG_NS ? SVG_NS : ns);
  }
  /** Searches what is attached to `body`. */
  getElementById(id: string): FakeElement | null {
    return this.body.querySelectorAll(`#${id}`)[0] ?? null;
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
  /** Listeners not removed, timers not cleared or fired, frames not canceled or run. */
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

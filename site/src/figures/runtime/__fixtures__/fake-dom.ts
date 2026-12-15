/**
 * A tiny fake DOM for the runtime tests (bun has no DOM and the site has no DOM library): enough of
 * Element, events, focus, timers, requestAnimationFrame, matchMedia and IntersectionObserver to drive
 * stepper.ts, mount.ts and attach.ts deterministically. It parses the markup chrome.ts generates (and
 * kit SVG); it is not a general HTML parser. Test-only: never imported by the site.
 */

type Listener = (event: FakeEvent) => void;

export interface FakeEvent {
  readonly type: string;
  readonly target: FakeElement;
  readonly key?: string;
  readonly metaKey?: boolean;
  readonly ctrlKey?: boolean;
  readonly altKey?: boolean;
  defaultPrevented: boolean;
  preventDefault(): void;
}

const kebab = (name: string): string => name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

export class FakeElement {
  readonly tagName: string;
  readonly attributes = new Map<string, string>();
  children: FakeElement[] = [];
  parent: FakeElement | null = null;
  /** Text of a text node (tagName "#text"). */
  text = "";
  private readonly listeners = new Map<string, Set<Listener>>();
  readonly dataset: Record<string, string | undefined>;

  get ownerDocument(): FakeDocument {
    return this.doc;
  }
  get parentElement(): FakeElement | null {
    return this.parent;
  }
  set className(value: string) {
    this.setAttribute("class", value);
  }
  get className(): string {
    return this.getAttribute("class") ?? "";
  }

  constructor(
    tagName: string,
    readonly doc: FakeDocument,
  ) {
    this.tagName = tagName.toLowerCase();
    const self = this;
    this.dataset = new Proxy({} as Record<string, string | undefined>, {
      get: (_t, key: string) => self.getAttribute(`data-${kebab(key)}`) ?? undefined,
      set: (_t, key: string, value: string) => {
        self.setAttribute(`data-${kebab(key)}`, String(value));
        return true;
      },
      deleteProperty: (_t, key: string) => {
        self.removeAttribute(`data-${kebab(key)}`);
        return true;
      },
    });
  }

  getAttribute(name: string): string | null {
    return this.attributes.has(name) ? this.attributes.get(name)! : null;
  }
  setAttribute(name: string, value: string): void {
    this.attributes.set(name, String(value));
  }
  removeAttribute(name: string): void {
    this.attributes.delete(name);
  }
  hasAttribute(name: string): boolean {
    return this.attributes.has(name);
  }
  toggleAttribute(name: string, force?: boolean): boolean {
    const on = force ?? !this.hasAttribute(name);
    if (on) this.setAttribute(name, "");
    else this.removeAttribute(name);
    return on;
  }
  get hidden(): boolean {
    return this.hasAttribute("hidden");
  }
  set hidden(value: boolean) {
    this.toggleAttribute("hidden", value);
  }
  get classList(): { contains(name: string): boolean; toggle(name: string, force?: boolean): void; add(name: string): void; remove(name: string): void } {
    const read = (): string[] => (this.getAttribute("class") ?? "").split(/\s+/).filter(Boolean);
    const write = (names: string[]): void => this.setAttribute("class", names.join(" "));
    return {
      contains: (name) => read().includes(name),
      add: (name) => write(read().includes(name) ? read() : [...read(), name]),
      remove: (name) => write(read().filter((n) => n !== name)),
      toggle: (name, force) => {
        const has = read().includes(name);
        const on = force ?? !has;
        if (on && !has) write([...read(), name]);
        if (!on && has) write(read().filter((n) => n !== name));
      },
    };
  }

  get textContent(): string {
    return this.tagName === "#text" ? this.text : this.children.map((child) => child.textContent).join("");
  }
  set textContent(value: string) {
    if (this.tagName === "#text") {
      this.text = value;
      return;
    }
    for (const child of this.children) child.parent = null;
    this.children = [];
    if (value !== "") this.append(textNode(value, this.doc));
  }
  get firstElementChild(): FakeElement | null {
    return this.children.find((child) => child.tagName !== "#text") ?? null;
  }
  /** The children as markup, attributes in the order they were set (enough to compare two parsed frames). */
  get innerHTML(): string {
    const escapeText = (text: string): string => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    return this.children
      .map((child) =>
        child.tagName === "#text"
          ? escapeText(child.text)
          : `<${child.tagName}${[...child.attributes].map(([name, value]) => ` ${name}="${escapeText(value).replace(/"/g, "&quot;")}"`).join("")}>${child.innerHTML}</${child.tagName}>`,
      )
      .join("");
  }
  set innerHTML(html: string) {
    for (const child of this.children) child.parent = null;
    this.children = [];
    for (const node of parseHtml(html, this.doc)) this.append(node);
  }
  insertAdjacentHTML(where: "beforeend", html: string): void {
    if (where !== "beforeend") throw new Error(`fake-dom: insertAdjacentHTML("${where}") is not supported`);
    for (const node of parseHtml(html, this.doc)) this.append(node);
  }
  /** `details.open`. */
  get open(): boolean {
    return this.hasAttribute("open");
  }
  set open(value: boolean) {
    this.toggleAttribute("open", value);
  }

  append(child: FakeElement): void {
    child.parent = this;
    this.children.push(child);
  }
  get isConnected(): boolean {
    let node: FakeElement | null = this;
    while (node.parent) node = node.parent;
    return node === this.doc.body;
  }

  /** Every element below this one, depth first. */
  *descendants(): Generator<FakeElement> {
    for (const child of this.children) {
      if (child.tagName === "#text") continue;
      yield child;
      yield* child.descendants();
    }
  }
  matches(selector: string): boolean {
    return selector.split(",").some((part) => matchesCompound(this, part.trim()));
  }
  querySelector<T = FakeElement>(selector: string): T | null {
    for (const node of this.descendants()) if (node.matches(selector)) return node as unknown as T;
    return null;
  }
  querySelectorAll<T = FakeElement>(selector: string): T[] {
    return [...this.descendants()].filter((node) => node.matches(selector)) as unknown as T[];
  }
  closest<T = FakeElement>(selector: string): T | null {
    let node: FakeElement | null = this;
    while (node && node.tagName !== "#text") {
      if (node.matches(selector)) return node as unknown as T;
      node = node.parent;
    }
    return null;
  }
  contains(other: FakeElement | null): boolean {
    let node = other;
    while (node) {
      if (node === this) return true;
      node = node.parent;
    }
    return false;
  }

  addEventListener(type: string, listener: Listener): void {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(listener);
  }
  removeEventListener(type: string, listener: Listener): void {
    this.listeners.get(type)?.delete(listener);
  }
  listenerCount(): number {
    let count = 0;
    for (const set of this.listeners.values()) count += set.size;
    return count;
  }
  /** Bubbles from this element up to the root. */
  dispatch(type: string, init: Partial<Omit<FakeEvent, "type" | "target" | "preventDefault" | "defaultPrevented">> = {}): FakeEvent {
    const event: FakeEvent = {
      type,
      target: this,
      ...init,
      defaultPrevented: false,
      preventDefault() {
        this.defaultPrevented = true;
      },
    };
    let node: FakeElement | null = this;
    while (node) {
      for (const listener of [...(node.listeners.get(type) ?? [])]) listener(event);
      node = node.parent;
    }
    return event;
  }
  click(): FakeEvent {
    return this.dispatch("click");
  }
  focus(): void {
    this.doc.activeElement = this;
  }
}

function textNode(value: string, doc: FakeDocument): FakeElement {
  const node = new FakeElement("#text", doc);
  node.text = value;
  return node;
}

/** Compound selector: optional tag, then any of `.class`, `[attr]`, `[attr="value"]`. */
function matchesCompound(node: FakeElement, selector: string): boolean {
  if (node.tagName === "#text") return false;
  const parts = selector.match(/^([a-zA-Z][\w-]*)?((?:\.[\w-]+|\[[\w-]+(?:="[^"]*")?\])*)$/);
  if (!parts) throw new Error(`fake-dom: unsupported selector ${JSON.stringify(selector)}`);
  if (parts[1] && parts[1].toLowerCase() !== node.tagName) return false;
  for (const piece of parts[2]!.match(/\.[\w-]+|\[[\w-]+(?:="[^"]*")?\]/g) ?? []) {
    if (piece.startsWith(".")) {
      if (!(node.getAttribute("class") ?? "").split(/\s+/).includes(piece.slice(1))) return false;
    } else {
      const m = piece.match(/^\[([\w-]+)(?:="([^"]*)")?\]$/)!;
      const value = node.getAttribute(m[1]!);
      if (value === null) return false;
      if (m[2] !== undefined && value !== m[2]) return false;
    }
  }
  return true;
}

const unescape = (text: string): string => text.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");

/** Parses well-formed generated markup: elements, attributes, text, self-closing tags, comments. */
export function parseHtml(html: string, doc: FakeDocument): FakeElement[] {
  const top: FakeElement[] = [];
  const stack: FakeElement[] = [];
  const add = (node: FakeElement): void => {
    if (stack.length) stack[stack.length - 1]!.append(node);
    else top.push(node);
  };
  const token = /<!--[\s\S]*?-->|<\/([a-zA-Z][\w-]*)\s*>|<([a-zA-Z][\w-]*)((?:\s+[^\s=/>]+(?:="[^"]*")?)*)\s*(\/?)>|([^<]+)/g;
  let match: RegExpExecArray | null;
  let consumed = 0;
  while ((match = token.exec(html))) {
    if (match.index !== consumed) throw new Error(`fake-dom: cannot parse at ${JSON.stringify(html.slice(consumed, consumed + 40))}`);
    consumed = token.lastIndex;
    if (match[0].startsWith("<!--")) continue;
    if (match[1]) {
      const open = stack.pop();
      if (!open || open.tagName !== match[1].toLowerCase()) throw new Error(`fake-dom: </${match[1]}> closes <${open?.tagName ?? "nothing"}>`);
      continue;
    }
    if (match[2]) {
      const node = new FakeElement(match[2], doc);
      for (const attr of match[3]!.matchAll(/([^\s=/>]+)(?:="([^"]*)")?/g)) node.setAttribute(attr[1]!, unescape(attr[2] ?? ""));
      add(node);
      if (!match[4]) stack.push(node);
      continue;
    }
    add(textNode(unescape(match[5]!), doc));
  }
  if (consumed !== html.length) throw new Error(`fake-dom: trailing markup ${JSON.stringify(html.slice(consumed, consumed + 40))}`);
  if (stack.length) throw new Error(`fake-dom: <${stack[stack.length - 1]!.tagName}> is never closed`);
  return top;
}

export class FakeDocument {
  activeElement: FakeElement | null = null;
  readonly body: FakeElement = new FakeElement("body", this);
  querySelector<T = FakeElement>(selector: string): T | null {
    return this.body.querySelector<T>(selector);
  }
  createElement(tag: string): FakeElement {
    return new FakeElement(tag, this);
  }
}

/** A controllable environment: a clock, rAF, timers, reduced motion and intersection, installed as globals. */
export class FakeWorld {
  readonly doc = new FakeDocument();
  now = 0;
  reducedMotion = false;
  /** `(max-width: 767px)` matches. */
  phone = false;
  /** The options every IntersectionObserver was made with. */
  readonly observerOptions: Array<{ rootMargin?: string } | undefined> = [];
  private frames = new Map<number, (time: number) => void>();
  private timers = new Map<number, { at: number; run: () => void }>();
  private nextId = 1;
  private observers: Array<{ callback: (entries: Array<{ isIntersecting: boolean }>) => void; targets: Set<unknown>; connected: boolean }> = [];
  private saved: Record<string, unknown> = {};

  install(): this {
    const g = globalThis as Record<string, unknown>;
    for (const name of ["window", "document", "requestAnimationFrame", "cancelAnimationFrame", "IntersectionObserver"]) this.saved[name] = g[name];
    const world = this;
    g.document = this.doc;
    g.window = {
      matchMedia: (query: string) => {
        const read: Record<string, () => boolean> = { "(prefers-reduced-motion: reduce)": () => world.reducedMotion, "(max-width: 767px)": () => world.phone };
        const matches = read[query];
        if (!matches) throw new Error(`fake-dom: unexpected media query ${query}`);
        return {
          get matches() {
            return matches();
          },
          addEventListener: () => undefined,
          removeEventListener: () => undefined,
        };
      },
      setTimeout: (run: () => void, ms = 0) => {
        const id = this.nextId++;
        this.timers.set(id, { at: this.now + ms, run });
        return id;
      },
      clearTimeout: (id: number) => {
        this.timers.delete(id);
      },
    };
    g.requestAnimationFrame = (run: (time: number) => void) => {
      const id = this.nextId++;
      this.frames.set(id, run);
      return id;
    };
    g.cancelAnimationFrame = (id: number) => {
      this.frames.delete(id);
    };
    g.IntersectionObserver = class {
      private readonly record: { callback: (entries: Array<{ isIntersecting: boolean }>) => void; targets: Set<unknown>; connected: boolean };
      constructor(callback: (entries: Array<{ isIntersecting: boolean }>) => void, options?: { rootMargin?: string }) {
        this.record = { callback, targets: new Set(), connected: true };
        world.observers.push(this.record);
        world.observerOptions.push(options);
      }
      observe(target: unknown): void {
        this.record.targets.add(target);
      }
      disconnect(): void {
        this.record.connected = false;
      }
    };
    return this;
  }
  uninstall(): void {
    const g = globalThis as Record<string, unknown>;
    for (const [name, value] of Object.entries(this.saved)) {
      if (value === undefined) delete g[name];
      else g[name] = value;
    }
  }

  /** Mounts markup under the document body and returns its first element. */
  render(html: string): FakeElement {
    const nodes = parseHtml(html, this.doc).filter((node) => node.tagName !== "#text");
    for (const node of nodes) this.doc.body.append(node);
    return nodes[0]!;
  }

  /** The figure scrolls into or out of view: every connected observer hears it. */
  intersect(isIntersecting: boolean): void {
    for (const observer of this.observers) if (observer.connected) observer.callback([{ isIntersecting }]);
  }
  pendingFrames(): number {
    return this.frames.size;
  }
  pendingTimers(): number {
    return this.timers.size;
  }
  /** Runs the frames queued right now at the current clock (frames they queue wait for the next call). */
  frame(): void {
    const due = [...this.frames.entries()];
    this.frames.clear();
    for (const [, run] of due) run(this.now);
  }
  /** Moves the clock, firing due timers in order and one animation frame per `frameMs`. */
  advance(ms: number, frameMs = 16): void {
    const end = this.now + ms;
    while (this.now < end) {
      const step = Math.min(frameMs, end - this.now);
      this.now += step;
      for (;;) {
        const due = [...this.timers.entries()].filter(([, timer]) => timer.at <= this.now).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        this.timers.delete(due[0]);
        due[1].run();
      }
      this.frame();
    }
  }
}


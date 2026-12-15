/**
 * TrackOverflow (src/components/ui/TrackOverflow.ts): the Mount that keeps a scroll region's or a tab
 * row's overflow state on the element itself.
 *
 * Two halves, and what each can show:
 *
 * - The kit's attachment is a Scene: `TestHost` records a mount without running its body, so a Scene
 *   shows WHICH elements the kit mounts it on (`[data-scroll-region]`: `region: true`; `role="tablist"`:
 *   `region: false`; nothing else) and nothing of what the body does.
 * - The body is run for real with `Mount.run` on a stand-in element (`FakeEl`): a hand-set box
 *   (`scrollWidth`, `clientWidth`, `scrollLeft`...) and fakes of the three browser APIs it reads
 *   (`ResizeObserver`, `MutationObserver`, `getComputedStyle`). That shows the rules (which attribute follows
 *   which box, when the tab stop stays, when the row scrolls), NOT a browser's layout engine: no real
 *   layout, scrolling or fade runs here. That is test/browser's job, and nothing there covers it yet.
 *   `isHost` is the one bridge from the stand-in to `HTMLElement`: the body touches only the members
 *   `FakeEl` has.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { Effect, Schema } from "effect";
import { Mount, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";

import { kitFor } from "./kit.ts";
import { TrackOverflow } from "./TrackOverflow.ts";

// ---------------------------------------------------------------------------------------------
// The kit attaches it
// ---------------------------------------------------------------------------------------------

const Message = UiSchema.TaggedEnum({ Nothing: {} });

/** One of each element the kit knows, and a plain one with a lookalike attribute. */
const Shelf = Html.component({ name: "Shelf", model: Schema.Null, message: Message }).make({
  init: () => null,
  update: { Nothing: ($) => $ },
  view: (h) => {
    const k = kitFor(h);
    return h.div.children(
      k.el("div", { role: "region", "aria-label": "Wide table", tabindex: 0, "data-scroll-region": "" }, ["wide"]),
      k.el("div", { role: "region", "aria-label": "Page links", tabindex: 0, "data-scroll-region": "links" }, ["links"]),
      k.el("div", { role: "tablist", "aria-label": "Files" }, ["tabs"]),
      k.el("div", { class: "plain", "aria-label": "Plain" }, ["plain"]),
    );
  },
});

describe("TrackOverflow: where the kit attaches it", () => {
  test("a [data-scroll-region] gets region: true (links too), a tablist gets region: false, a plain element gets none", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(Shelf, {});
      scene
        .expectMount(Locator.attr("aria-label", "Wide table"), TrackOverflow({ region: true }))
        .expectMount(Locator.attr("aria-label", "Page links"), TrackOverflow({ region: true }))
        .expectMount(Locator.attr("aria-label", "Files"), TrackOverflow({ region: false }))
        // Every mount was named above: the plain element started none (an unnamed one blocks the next message step).
        .expect(HtmlLocator.role("region", { name: "Wide table" })).toExist()
        .expect(Locator.attr("aria-label", "Plain")).toExist();
    }).pipe(Effect.scoped, Effect.runPromise));

  test("the args tell a region from a row: a different `region` is a different mount", () => {
    expect(TrackOverflow({ region: true })).not.toEqual(TrackOverflow({ region: false }));
  });
});

// ---------------------------------------------------------------------------------------------
// The body, on a stand-in element
// ---------------------------------------------------------------------------------------------

type Listener = () => void;

/** What the body reads and writes of an element, with a box the test sets. */
class FakeEl {
  readonly attrs = new Map<string, string>();
  readonly listeners = new Map<string, Set<Listener>>();
  readonly dataset: { scrollRegion?: string } = {};
  scrollWidth = 0;
  clientWidth = 0;
  scrollHeight = 0;
  clientHeight = 0;
  /** A browser keeps the position inside the content: [0, scrollWidth - clientWidth]. */
  #left = 0;
  #top = 0;
  get scrollLeft(): number {
    return this.#left;
  }
  set scrollLeft(value: number) {
    this.#left = Math.min(Math.max(0, value), Math.max(0, this.scrollWidth - this.clientWidth));
  }
  get scrollTop(): number {
    return this.#top;
  }
  set scrollTop(value: number) {
    this.#top = Math.min(Math.max(0, value), Math.max(0, this.scrollHeight - this.clientHeight));
  }
  clientLeft = 0;
  left = 0;
  overflowY = "visible";
  /** A selected tab's place inside the row's content (not the viewport), if the row has one. */
  selected: { readonly offset: number; readonly width: number } | null = null;
  constructor(attrs: Readonly<Record<string, string>>) {
    for (const [name, value] of Object.entries(attrs)) this.attrs.set(name, value);
    if (attrs["data-scroll-region"] !== undefined) this.dataset.scrollRegion = attrs["data-scroll-region"];
  }
  getAttribute = (name: string): string | null => this.attrs.get(name) ?? null;
  setAttribute = (name: string, value: string): void => void this.attrs.set(name, value);
  removeAttribute = (name: string): void => void this.attrs.delete(name);
  hasAttribute = (name: string): boolean => this.attrs.has(name);
  addEventListener = (type: string, listener: Listener): void => void this.listeners.set(type, (this.listeners.get(type) ?? new Set()).add(listener));
  removeEventListener = (type: string, listener: Listener): void => void this.listeners.get(type)?.delete(listener);
  getBoundingClientRect = () => ({ left: this.left, width: this.clientWidth });
  querySelector = (_selector: string) => {
    const selected = this.selected;
    return selected === null ? null : { getBoundingClientRect: () => ({ left: this.left + selected.offset - this.scrollLeft, width: selected.width }) };
  };
  /** The browser fires `scroll` after the position changed. */
  scrollTo(left: number, top = 0): void {
    this.scrollLeft = left;
    this.scrollTop = top;
    for (const listener of this.listeners.get("scroll") ?? []) listener();
  }
}

const isHost = (candidate: object): candidate is HTMLElement => candidate instanceof FakeEl;

/** A host as `HTMLElement`, and the stand-in to move its box. */
const hostWith = (attrs: Readonly<Record<string, string>>): { readonly el: FakeEl; readonly node: HTMLElement } => {
  const el = new FakeEl(attrs);
  const node: object = el;
  if (!isHost(node)) throw new Error("FakeEl is the host");
  return { el, node };
};

class FakeObserver {
  static readonly live = new Set<FakeObserver>();
  disconnected = false;
  constructor(readonly callback: Listener) {
    FakeObserver.live.add(this);
  }
  observe(): void {}
  disconnect(): void {
    this.disconnected = true;
    FakeObserver.live.delete(this);
  }
}
class FakeResize extends FakeObserver {
  static last: FakeResize | null = null;
  constructor(callback: Listener) {
    super(callback);
    FakeResize.last = this;
  }
}
class FakeMutation extends FakeObserver {
  static last: FakeMutation | null = null;
  constructor(callback: Listener) {
    super(callback);
    FakeMutation.last = this;
  }
}

const globals = ["ResizeObserver", "MutationObserver", "getComputedStyle"] as const;
const saved = new Map<string, PropertyDescriptor | undefined>();
const install = (name: string, value: unknown): void => void Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });

/** `getComputedStyle(node)` reads the stand-in's `overflowY`. */
const computedStyle = (node: unknown): { overflowY: string } => ({ overflowY: node instanceof FakeEl ? node.overflowY : "visible" });

beforeEach(() => {
  for (const name of globals) saved.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
  install("ResizeObserver", FakeResize);
  install("MutationObserver", FakeMutation);
  install("getComputedStyle", computedStyle);
  FakeResize.last = null;
  FakeMutation.last = null;
  FakeObserver.live.clear();
});
afterEach(() => {
  for (const name of globals) {
    const descriptor = saved.get(name);
    if (descriptor === undefined) Reflect.deleteProperty(globalThis, name);
    else Object.defineProperty(globalThis, name, descriptor);
  }
});

/** Mounts the body on `node` for the test's length; `region` as the kit passes it. */
const mounted = (node: HTMLElement, region: boolean, body: Effect.Effect<void>): Promise<void> =>
  Effect.gen(function* () {
    yield* Mount.run(TrackOverflow, { node, args: { region }, send: () => Effect.void });
    yield* body;
  }).pipe(Effect.scoped, Effect.runPromise);

const resized = (): void => {
  const observer = FakeResize.last;
  if (observer === null) throw new Error("the body made no ResizeObserver");
  observer.callback();
};

describe("TrackOverflow: a scroll region (region: true)", () => {
  test("fits: no tab stop is added, no edge is named", () => {
    const { el, node } = hostWith({ "data-scroll-region": "" });
    el.scrollWidth = el.clientWidth = 300;
    el.scrollHeight = el.clientHeight = 100;
    return mounted(node, true, Effect.sync(() => expect([...el.attrs.keys()]).toEqual(["data-scroll-region"])));
  });

  test("overflows sideways: it takes the tab stop and names the cut edge, which follows the scroll", () => {
    const { el, node } = hostWith({ "data-scroll-region": "" });
    el.scrollWidth = 600;
    el.clientWidth = 200;
    return mounted(
      node,
      true,
      Effect.sync(() => {
        expect(el.getAttribute("tabindex")).toBe("0");
        expect(el.getAttribute("data-overflow")).toBe("end");
        el.scrollTo(150);
        expect(el.getAttribute("data-overflow")).toBe("start end");
        el.scrollTo(400);
        expect(el.getAttribute("data-overflow")).toBe("start");
        el.scrollTo(0);
        expect(el.getAttribute("data-overflow")).toBe("end");
      }),
    );
  });

  test("a resize that removes the overflow takes the tab stop and the edges back", () => {
    const { el, node } = hostWith({ "data-scroll-region": "", tabindex: "0" });
    el.scrollWidth = 600;
    el.clientWidth = 200;
    return mounted(
      node,
      true,
      Effect.sync(() => {
        expect(el.getAttribute("data-overflow")).toBe("end");
        el.clientWidth = 600;
        resized();
        expect(el.hasAttribute("tabindex")).toBe(false);
        expect(el.hasAttribute("data-overflow")).toBe(false);
        // And back: narrower, it overflows again.
        el.clientWidth = 300;
        resized();
        expect(el.getAttribute("tabindex")).toBe("0");
        expect(el.getAttribute("data-overflow")).toBe("end");
      }),
    );
  });

  const tallRegion = (overflowY: string) => {
    const made = hostWith({ "data-scroll-region": "" });
    made.el.scrollWidth = made.el.clientWidth = 200;
    made.el.scrollHeight = 500;
    made.el.clientHeight = 100;
    made.el.overflowY = overflowY;
    return made;
  };

  test("a region that scrolls down names top and bottom as it scrolls", () => {
    const { el, node } = tallRegion("auto");
    return mounted(
      node,
      true,
      Effect.sync(() => {
        expect(el.getAttribute("data-overflow-y")).toBe("bottom");
        expect(el.hasAttribute("data-overflow")).toBe(false);
        el.scrollTo(0, 200);
        expect(el.getAttribute("data-overflow-y")).toBe("top bottom");
        el.scrollTo(0, 400);
        expect(el.getAttribute("data-overflow-y")).toBe("top");
      }),
    );
  });

  test("a region that hides its vertical overflow names no vertical edge (it is not scrollable)", () => {
    const { el, node } = tallRegion("hidden");
    return mounted(node, true, Effect.sync(() => expect(el.hasAttribute("data-overflow-y")).toBe(false)));
  });

  test('data-scroll-region="links" fades but keeps no tab stop of its own: its links are the way in', () => {
    const { el, node } = hostWith({ "data-scroll-region": "links" });
    el.scrollWidth = 600;
    el.clientWidth = 200;
    return mounted(
      node,
      true,
      Effect.sync(() => {
        expect(el.getAttribute("data-overflow")).toBe("end");
        expect(el.hasAttribute("tabindex")).toBe(false);
      }),
    );
  });

  test("its scope is the element's life: the observers and the scroll listener stop with it", async () => {
    const { el, node } = hostWith({ "data-scroll-region": "" });
    el.scrollWidth = 600;
    el.clientWidth = 200;
    await mounted(node, true, Effect.sync(() => expect(el.listeners.get("scroll")?.size).toBe(1)));
    expect(el.listeners.get("scroll")?.size).toBe(0);
    expect(FakeObserver.live.size).toBe(0);
    // A scroll after the element went changes nothing.
    el.scrollTo(100);
    expect(el.getAttribute("data-overflow")).toBe("end");
  });
});

describe("TrackOverflow: a tab row (region: false)", () => {
  const row = () => {
    const made = hostWith({ role: "tablist" });
    made.el.scrollWidth = 600;
    made.el.clientWidth = 200;
    return made;
  };

  test("it never touches the tab stop (the tabs are the stops), and names the cut edge", () => {
    const { el, node } = row();
    return mounted(node, false, Effect.sync(() => {
      expect(el.hasAttribute("tabindex")).toBe(false);
      expect(el.getAttribute("data-overflow")).toBe("end");
    }));
  });

  test("the selected tab beyond the right edge is scrolled into view, clear of the fade", () => {
    const { el, node } = row();
    el.selected = { offset: 400, width: 80 };
    // right = 480, plus the 24 px fade, minus the 200 px window.
    return mounted(node, false, Effect.sync(() => {
      expect(el.scrollLeft).toBe(304);
      expect(el.getAttribute("data-overflow")).toBe("start end");
    }));
  });

  test("a selection that changes moves the row (the MutationObserver on aria-selected), left as well as right", () => {
    const { el, node } = row();
    el.selected = { offset: 10, width: 80 };
    return mounted(
      node,
      false,
      Effect.sync(() => {
        expect(el.scrollLeft).toBe(0);
        const mutation = FakeMutation.last;
        if (mutation === null) throw new Error("a tab row watches aria-selected");
        el.selected = { offset: 500, width: 80 };
        mutation.callback();
        // 500 + 80 + 24 - 200 = 404: past the end, so the browser stops at the last position (400).
        expect(el.scrollLeft).toBe(400);
        expect(el.getAttribute("data-overflow")).toBe("start");
        // Back to the first tab: 10 - 24 clamps to the start.
        el.selected = { offset: 10, width: 80 };
        mutation.callback();
        expect(el.scrollLeft).toBe(0);
        expect(el.getAttribute("data-overflow")).toBe("end");
      }),
    );
  });

  test("a row that fits is left alone", () => {
    const { el, node } = hostWith({ role: "tablist" });
    el.scrollWidth = el.clientWidth = 200;
    el.selected = { offset: 400, width: 80 };
    return mounted(
      node,
      false,
      Effect.sync(() => {
        expect(el.scrollLeft).toBe(0);
        expect(el.hasAttribute("data-overflow")).toBe(false);
      }),
    );
  });

  test("a region does not watch aria-selected (only a row does)", async () => {
    await mounted(hostWith({ "data-scroll-region": "" }).node, true, Effect.void);
    expect(FakeMutation.last).toBeNull();
    await mounted(hostWith({ role: "tablist" }).node, false, Effect.void);
    expect(FakeMutation.last).not.toBeNull();
  });
});

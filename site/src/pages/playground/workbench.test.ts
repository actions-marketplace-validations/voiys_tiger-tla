/**
 * The state graph's stylesheet loads with the graph, once (QA P0: /visualizer.css was never linked after
 * the port, so the graph drew unstyled: the `.viz-sr` line in the box's corner, an svg thousands of px tall).
 */
import { describe, expect, test } from "bun:test";

import { snapToWholeLine } from "./studio.ts";
import { VISUALIZER_CSS_URL, loadStylesheet, type StylesheetDocument } from "./workbench.ts";

interface FakeLink {
  rel: string;
  href: string;
  sheet: object | null;
  readonly fire: (event: "load" | "error") => void;
  readonly addEventListener: (event: string, listener: () => void) => void;
  readonly remove: () => void;
}

/** A document with only what `loadStylesheet` reads: links in the head, found by rel and href. */
const fakeDocument = () => {
  const links: Array<FakeLink> = [];
  const doc: StylesheetDocument = {
    head: { appendChild: (node) => links.push(node as unknown as FakeLink) },
    createElement: () => {
      const listeners = new Map<string, Array<() => void>>();
      const link: FakeLink = {
        rel: "",
        href: "",
        sheet: null,
        fire: (event) => {
          if (event === "load") link.sheet = {};
          for (const listener of listeners.get(event) ?? []) listener();
        },
        addEventListener: (event, listener) => listeners.set(event, [...(listeners.get(event) ?? []), listener]),
        remove: () => void links.splice(links.indexOf(link), 1),
      };
      return link as unknown as HTMLLinkElement;
    },
    querySelector: (selector) => (links.find((link) => selector === `link[rel="${link.rel}"][href="${link.href}"]`) as unknown as HTMLLinkElement) ?? null,
  };
  return { doc, links };
};

describe("the graph's stylesheet", () => {
  test("is /visualizer.css, the file the graph's own classes are in", async () => {
    expect(VISUALIZER_CSS_URL).toBe("/visualizer.css");
    const css = await Bun.file(new URL("../../../public/visualizer.css", import.meta.url)).text();
    expect(css).toContain(".viz-sr");
  });

  test("is linked once, and the graph waits for it to load", async () => {
    const { doc, links } = fakeDocument();
    let loaded = false;
    const first = loadStylesheet(doc, VISUALIZER_CSS_URL).then(() => (loaded = true));
    const second = loadStylesheet(doc, VISUALIZER_CSS_URL);
    expect(links.map((link) => [link.rel, link.href])).toEqual([["stylesheet", "/visualizer.css"]]);
    await Promise.resolve();
    expect(loaded).toBe(false);
    links[0]?.fire("load");
    await Promise.all([first, second]);
    expect(loaded).toBe(true);
    // A later boot (another visit to the page) finds it loaded: no second link.
    await loadStylesheet(doc, VISUALIZER_CSS_URL);
    expect(links).toHaveLength(1);
  });

  test("one that cannot load fails the load and goes, so the next boot links it again", async () => {
    const { doc, links } = fakeDocument();
    const attempt = loadStylesheet(doc, VISUALIZER_CSS_URL);
    links[0]?.fire("error");
    await expect(attempt).rejects.toThrow();
    expect(links).toHaveLength(0);
    void loadStylesheet(doc, VISUALIZER_CSS_URL);
    expect(links).toHaveLength(1);
  });
});

describe("the editor after a step's line is scrolled into view (QA: the top line was cut in half)", () => {
  /** Twenty-pixel lines under 8 px of padding, line 4 wrapped onto two rows. */
  const view = (scrollTop: number) => {
    const blocks = [0, 20, 40, 60, 100, 120].map((top, index, all) => ({ top, bottom: all[index + 1] ?? top + 20 }));
    const scrollDOM = { scrollTop } as HTMLElement;
    return {
      scrollDOM,
      documentPadding: { top: 8 },
      lineBlockAtHeight: (height: number) => blocks.find((block) => height >= block.top && height < block.bottom) ?? blocks[blocks.length - 1]!,
    };
  };

  test("a top line cut by more than half moves out; by less than half comes in whole", () => {
    const most = view(8 + 40 + 15);
    snapToWholeLine(most);
    expect(most.scrollDOM.scrollTop).toBe(8 + 60);
    const little = view(8 + 40 + 4);
    snapToWholeLine(little);
    expect(little.scrollDOM.scrollTop).toBe(8 + 40);
  });

  test("a wrapped line is one block: it snaps to the block, not a row", () => {
    const wrapped = view(8 + 60 + 25);
    snapToWholeLine(wrapped);
    expect(wrapped.scrollDOM.scrollTop).toBe(8 + 100);
  });

  test("already whole, or at the top: nothing moves", () => {
    for (const top of [0, 5, 8, 8 + 40]) {
      const whole = view(top);
      snapToWholeLine(whole);
      expect(whole.scrollDOM.scrollTop).toBe(top);
    }
  });
});

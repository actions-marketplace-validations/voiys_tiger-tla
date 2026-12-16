import { describe, expect, test } from "bun:test";

import { HOST_TAGS } from "../hostTags.ts";
import { TOY_FIRST_FRAMES } from "../pages/learn/firstFrames.gen.ts";
import { HOSTS, fillHosts } from "./hosts.ts";

const firstToy = Object.keys(TOY_FIRST_FRAMES)[0]!;

describe("the host registry", () => {
  test("has one entry per tag entry.ts defines, and none besides", () => {
    expect(Object.keys(HOSTS).sort()).toEqual([...HOST_TAGS].sort());
  });

  test("fills a host from its attributes: a toy, a figure", () => {
    expect(fillHosts(`<tiger-toy data-toy="${firstToy}"></tiger-toy>`)).toBe(`<tiger-toy data-toy="${firstToy}">${TOY_FIRST_FRAMES[firstToy]}</tiger-toy>`);
    const figure = fillHosts('<tiger-figure data-figure="oversell" data-load="near" data-fig="Fig 2"></tiger-figure>');
    expect(figure.startsWith('<tiger-figure data-figure="oversell" data-load="near" data-fig="Fig 2"><')).toBe(true);
    expect(figure.endsWith("</tiger-figure>")).toBe(true);
  });

  test("leaves a host empty on purpose only where its tag may be", () => {
    for (const html of ['<tiger-editor class="pg-editor" data-first-frame="view"></tiger-editor>', '<tiger-figure data-figure="lease" data-load="none" data-first-frame="view"></tiger-figure>']) {
      expect(fillHosts(html)).toBe(html);
    }
    expect(() => fillHosts(`<tiger-toy data-toy="${firstToy}" data-first-frame="view"></tiger-toy>`)).toThrow(/may not be empty on purpose/);
  });

  test("fails loud: an unknown host, children in a host, no filler, an unknown toy, an empty frame", () => {
    expect(() => fillHosts("<tiger-unknown></tiger-unknown>")).toThrow(/not a registered host/);
    expect(() => fillHosts(`<tiger-toy data-toy="${firstToy}"><p>x</p></tiger-toy>`)).toThrow(/rendered with children/);
    expect(() => fillHosts("<tiger-editor></tiger-editor>")).toThrow(/has no filler/);
    expect(() => fillHosts('<tiger-toy data-toy="no-such-toy"></tiger-toy>')).toThrow(/no first frame/);
    expect(() => fillHosts("<tiger-x></tiger-x>", { "tiger-x": { fill: () => "" } })).toThrow(/empty frame/);
  });

  test("a filler reads the attribute values unescaped", () => {
    let seen: Readonly<Record<string, string>> = {};
    fillHosts('<tiger-x data-caption="Fig &quot;2&quot; &amp; more"></tiger-x>', { "tiger-x": { fill: (attrs) => ((seen = attrs), "<p/>") } });
    expect(seen["data-caption"]).toBe('Fig "2" & more');
  });
});

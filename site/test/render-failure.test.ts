/**
 * A page whose view fails on the server never ships an empty page: the render throws (the Worker
 * answers 500). Effect UI's server render on its own would log the defect and render the fallback.
 */
import { describe, expect, test } from "bun:test";
import { Schema } from "effect";
import { Html } from "effect/ui/html";

import type { SiteApp } from "../src/App.ts";
import { AppRoute } from "../src/routes.ts";
import { NO_SHARES_OR_PRESETS, RenderFailure, renderAppHtml, renderRootHtml } from "../src/server/render.ts";

const Broken = Html.component({ name: "App", props: Schema.Struct({ route: AppRoute }), model: Schema.Null, message: Schema.Never }).make({
  init: () => null,
  update: ($) => $.model,
  view: () => {
    throw new Error("a view defect on purpose");
  },
});

describe("server render", () => {
  test("a view defect fails the render", async () => {
    await expect(renderRootHtml(Broken as unknown as typeof SiteApp, "/downloads", NO_SHARES_OR_PRESETS)).rejects.toBeInstanceOf(RenderFailure);
  });

  test("the real app renders /downloads with its state after the container", async () => {
    const html = await renderAppHtml("/downloads", NO_SHARES_OR_PRESETS);
    expect(html.startsWith('<div id="app">')).toBe(true);
    expect(html).toMatch(/<\/div><script type="application\/json" id="app-state">\{/);
  });
});

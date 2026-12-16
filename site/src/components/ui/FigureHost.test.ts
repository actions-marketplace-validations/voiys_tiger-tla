/**
 * FigureHost and FigureSteps in Effect UI: what the Worker renders (an empty host the filler fills), and a
 * page that drives its figure through the mount's args and hears it through the mount's events (a Scene:
 * no DOM, the mount is recorded, not run; its body is attach.ts, tested in src/figures/host.test.ts).
 */
import { describe, expect, test } from "bun:test";
import { Effect, Schema } from "effect";
import { Component, UiSchema } from "effect/ui";
import { Html, HtmlServer } from "effect/ui/html";
import { HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";

import { fillFigure } from "../../figures/fill.ts";
import { manifestOf } from "../../figures/parts.ts";
import { FigureSteps } from "../../figures/steps.ts";
import { AttachFigure, FigureHost, type FigureEvent } from "./FigureHost.ts";

const run = <A>(effect: Effect.Effect<A, never, import("effect").Scope.Scope>) => Effect.runPromise(Effect.scoped(effect));

const ORACLE = manifestOf("oracle").steps;
const list = (variant: "default" | "fixed") => Locator.and(Locator.className("fig-steps-list"), Locator.attr("data-for", variant));
const last = ORACLE.default.length - 1;

const DocsMessage = UiSchema.TaggedEnum({
  ReadiedFigure: {},
  MovedFigure: { step: Schema.Number },
  SwitchedFigure: { variant: Schema.Literals(["default", "fixed"]), step: Schema.Number },
  PickedStep: { step: Schema.Number },
  ToggledSteps: {},
});

/** The docs page's figure and its step list, as the docs page draws them. */
const DocsFigure = Html.component({
  name: "DocsFigure",
  model: Schema.Struct({ step: Schema.Number, variant: Schema.Literals(["default", "fixed"]), open: Schema.Boolean, ready: Schema.Boolean }),
  message: DocsMessage,
}).make({
  init: () => ({ step: last, variant: "default" as const, open: false, ready: false }),
  update: {
    ReadiedFigure: ($) => ({ ...$.model, ready: true }),
    MovedFigure: ($, { step }) => ({ ...$.model, step }),
    SwitchedFigure: ($, { variant, step }) => ({ ...$.model, variant, step }),
    PickedStep: ($, { step }) => ({ ...$.model, step }),
    ToggledSteps: ($) => ({ ...$.model, open: !$.model.open }),
  },
  view: (h, model) =>
    h.div(
      FigureHost(h, { id: "oracle", fig: "Fig 1", load: "near", step: model.step, variant: model.variant }, (event: FigureEvent) =>
        event._tag === "Ready"
          ? DocsMessage.ReadiedFigure()
          : event._tag === "Stepped"
            ? DocsMessage.MovedFigure({ step: event.step })
            : event._tag === "ChangedVariant"
              ? DocsMessage.SwitchedFigure({ variant: event.variant, step: event.step })
              : Component.noop,
      ),
      FigureSteps(h, {
        id: "oracle",
        step: model.step,
        variant: model.variant,
        open: model.open,
        ready: model.ready,
        onPick: (step) => DocsMessage.PickedStep({ step }),
        onToggle: DocsMessage.ToggledSteps(),
      }),
    ),
});

describe("FigureHost on the server", () => {
  test("the view draws an empty host with its args as data-*; the filler's frame is what fills it", async () => {
    const rendered = await Effect.runPromise(HtmlServer.renderToHtml(DocsFigure, {}));
    expect(rendered.failures).toEqual([]);
    const host = rendered.html.match(/<tiger-figure[^>]*>([\s\S]*?)<\/tiger-figure>/);
    expect(host).not.toBeNull();
    expect(host![1]).toBe("");
    const attrs = Object.fromEntries([...host![0].matchAll(/ ([a-z-]+)="([^"]*)"/g)].map((match) => [match[1]!, match[2]!]));
    expect(attrs).toEqual({ class: "fig-host", "data-figure": "oracle", "data-load": "near", "data-fig": "Fig 1", "data-step": String(last), "data-variant": "default" });
    // The Worker's registry fills it from those attributes: the reserved card, on the step the page shows.
    expect(fillFigure(attrs)).toContain("data-reserve");
  });

  test("the step list is markup from the Model: the page's step current, items off until the figure is ready", async () => {
    const rendered = await Effect.runPromise(HtmlServer.renderToHtml(DocsFigure, {}));
    const list = rendered.html.slice(rendered.html.indexOf('class="fig-steps"'));
    expect(list).toContain('data-figure-steps="oracle"');
    expect((list.match(/aria-current="step"/g) ?? []).length).toBe(1);
    expect(list).toMatch(new RegExp(`data-step="${last}"[^>]*aria-current="step"|aria-current="step"[^>]*data-step="${last}"`));
    expect((list.match(/aria-disabled="true"/g) ?? []).length).toBe(ORACLE.default.length + ORACLE.fixed!.length + 1);
    expect(list).toContain("All 6 lines");
    expect(list).toContain("All 7 lines");
  });
});

describe("FigureHost in a page (Scene)", () => {
  test("the mount gets the args; its events reach update; a pick in the list moves the figure", () =>
    run(
      Effect.gen(function* () {
        const s = yield* HtmlScene.make(DocsFigure, {});
        const item = (step: number) => Locator.inside(list("default"), Locator.attr("data-step", String(step)));
        s.expectMount(AttachFigure({ id: "oracle", fig: "Fig 1", load: "near", step: last, variant: "default" }))
          .expect(item(1))
          .toHaveAttribute("aria-disabled", "true")
          .mounted(AttachFigure, { _tag: "Ready", step: last, count: last + 1, variant: "default" })
          .expect(item(1))
          .toHaveAttribute("aria-disabled", false)
          // The reader picks line 2 in the list: the figure is told through its args.
          .click(item(1))
          .expectMount(AttachFigure({ id: "oracle", fig: "Fig 1", load: "near", step: 1, variant: "default" }))
          .expect(item(1))
          .toHaveAttribute("aria-current", "step")
          // The reader steps the figure itself: the list follows.
          .mounted(AttachFigure, { _tag: "Stepped", step: 3, by: "reader" })
          .expectMount(AttachFigure({ id: "oracle", fig: "Fig 1", load: "near", step: 3, variant: "default" }))
          .expect(item(3))
          .toHaveAttribute("aria-current", "step")
          // Landed is not mapped by this page: nothing is sent.
          .mounted(AttachFigure, { _tag: "Landed", step: 3 })
          // The reader switches the run (told before the move): the other list shows, its last line current.
          .mounted(AttachFigure, { _tag: "ChangedVariant", variant: "fixed", step: ORACLE.fixed!.length - 1 })
          .mounted(AttachFigure, { _tag: "Stepped", step: ORACLE.fixed!.length - 1, by: "reader" })
          .expectMount(AttachFigure({ id: "oracle", fig: "Fig 1", load: "near", step: ORACLE.fixed!.length - 1, variant: "fixed" }))
          .expect(list("fixed"))
          .toHaveAttribute("hidden", false)
          .expect(list("default"))
          .toHaveAttribute("hidden", "");
      }),
    ));

  test("the phone toggle folds the list from the Model", () =>
    run(
      Effect.gen(function* () {
        const s = yield* HtmlScene.make(DocsFigure, {});
        const toggle = Locator.className("fig-steps-toggle");
        s.expectMount(AttachFigure({ id: "oracle", fig: "Fig 1", load: "near", step: last, variant: "default" }))
          .mounted(AttachFigure, { _tag: "Ready", step: last, count: last + 1, variant: "default" })
          .expect(toggle)
          .toHaveAttribute("aria-expanded", "false")
          .click(toggle)
          .expect(toggle)
          .toHaveAttribute("aria-expanded", "true")
          .expect(Locator.className("fig-steps"))
          .toHaveAttribute("data-open", "");
      }),
    ));
});

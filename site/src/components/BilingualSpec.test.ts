/**
 * The spec panel as an Effect UI component: what the reader's pointer, focus and presses tell the
 * chapter (a Story), and what it draws from the chapter's props (server render): the served spec's
 * markup, a highlight attribute only when it is true, the stale notice, the flash, the broken rule.
 */
import { describe, expect, test } from "bun:test";
import { Effect, type Scope } from "effect";
import { HtmlServer } from "effect/ui/html";
import { Story } from "effect/ui/testing";

import { canonicalMarkup, goldenHtml, portedMarkup, regionsOf } from "../../test/support/golden.ts";
import { LEARN_CHAPTERS } from "../pages/learn/chapters/index.ts";
import { hasLesson } from "../pages/learn/lesson/lessons.ts";
import { BilingualSpec, BilingualSpecEvents, BilingualSpecMessage, type BilingualSpecProps } from "./BilingualSpec.ts";

const run = <A>(effect: Effect.Effect<A, never, Scope.Scope>) => Effect.runPromise(Effect.scoped(effect));

const propsOf = (slug: BilingualSpecProps["slug"], extra: Partial<BilingualSpecProps> = {}): BilingualSpecProps => ({
  slug,
  which: "starter",
  idBase: `learn-spec-${slug}`,
  activeAction: null,
  hoverAction: null,
  changedVars: [],
  violatedName: null,
  flash: null,
  staleNotice: null,
  ...extra,
});

const render = async (props: BilingualSpecProps): Promise<string> => {
  const rendered = await Effect.runPromise(HtmlServer.renderToHtml(BilingualSpec, props));
  if (rendered.failures.length > 0) throw new Error(JSON.stringify(rendered.failures));
  return rendered.html;
};

describe("BilingualSpec", () => {
  test("its first render is the spec on the chapter's golden page (kit attributes and ids aside), for every exercise chapter", async () => {
    for (const chapter of LEARN_CHAPTERS.filter((entry) => !hasLesson(entry.slug))) {
      const props = propsOf(chapter.slug);
      const golden = /<section aria-label="The spec, [^"]*" class="bspec"[^>]*>[\s\S]*?<\/section>/.exec(regionsOf(goldenHtml(`learn-${chapter.slug}`)).page)?.[0];
      if (golden === undefined) throw new Error(`${chapter.slug}: the golden page has no spec`);
      expect(portedMarkup(canonicalMarkup(await render(props))), chapter.slug).toBe(portedMarkup(golden));
    }
  });

  test("highlights are drawn from the chapter's props, and only when true", async () => {
    const html = await render(
      propsOf("05-deadlock", { activeAction: "TakeFirst(0)", hoverAction: "ReleaseBoth", changedVars: ["probe"], flash: { action: "TakeSecond(1)", n: 1 }, staleNotice: "Showing the chapter's spec." }),
    );
    expect(html).not.toMatch(/data-[a-z]+="false"/);
    expect(html).toContain('data-stale="true"');
    expect(html).toMatch(/<p class="bspec-stale" role="status">Showing the chapter(&#39;|')s spec\.<\/p>/);
    const rows = [...html.matchAll(/<li [^>]*>/g)].map((match) => match[0]);
    const flagged = (name: string): ReadonlyArray<string> => rows.filter((row) => row.includes(`${name}="true"`)).map((row) => /data-line="(\d+)"/.exec(row)?.[1] ?? "?");
    expect(flagged("data-active").length).toBeGreaterThan(0);
    expect(flagged("data-hovered").length).toBeGreaterThan(0);
    expect(flagged("data-changed").length).toBeGreaterThan(0);
    // The flash marks only the step's header and its conditions.
    for (const row of rows.filter((entry) => entry.includes('data-flash="true"'))) expect(row).toMatch(/data-role="(guard|action_header)"/);
    expect(flagged("data-flash").length).toBeGreaterThan(0);
  });

  test("a broken rule is marked on its rows", async () => {
    const html = await render(propsOf("03-invariants", { violatedName: "TotalConserved" }));
    expect([...html.matchAll(/<li [^>]*data-violated="true"[^>]*>/g)].every((match) => match[0].includes('data-rule="TotalConserved"'))).toBe(true);
    expect(html).toContain('data-violated="true"');
  });

  test("pointer, focus and presses: the chapter hears the step once per change, and a pick", () =>
    run(
      Effect.gen(function* () {
        const story = yield* Story.make(BilingualSpec, propsOf("05-deadlock"));
        story.send(BilingualSpecMessage.PointedRow({ action: "TakeFirst(0)", rule: null })).emitted(BilingualSpecEvents.HoveredStep({ action: "TakeFirst(0)" }));
        // The same step again says nothing new.
        story.send(BilingualSpecMessage.PointedRow({ action: "TakeFirst(0)", rule: null }));
        story.send(BilingualSpecMessage.FocusedStep({ action: "ReleaseBoth" })).emitted(BilingualSpecEvents.HoveredStep({ action: "ReleaseBoth" }));
        // Leaving the rows keeps the focused step lit.
        story.send(BilingualSpecMessage.LeftRows());
        expect(story.model.hoverAction).toBe("ReleaseBoth");
        story.send(BilingualSpecMessage.BlurredStep({ action: "ReleaseBoth" })).emitted(BilingualSpecEvents.HoveredStep({ action: null }));
        story.send(BilingualSpecMessage.PressedRow({ action: "TakeSecond(1)" })).emitted(BilingualSpecEvents.PickedStep({ action: "TakeSecond(1)" }));
        story.send(BilingualSpecMessage.SelectedMode({ mode: "tla" }));
        expect(story.model.mode).toBe("tla");
      }),
    ));
});

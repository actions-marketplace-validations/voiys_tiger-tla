/**
 * The learn page on Effect UI: progress is read once in the browser (a Story) and shown in the index
 * without moving a row; the server renders none (golden parity is test/pages.test.ts).
 */
import { describe, expect, test } from "bun:test";
import { Effect, Option, type Scope } from "effect";
import { Router } from "effect/ui";
import { HtmlServer } from "effect/ui/html";
import { Story } from "effect/ui/testing";

import { AppRoute } from "../../routes.ts";
import { LearnPage, LearnPageMessage, Page } from "./page.ts";
import { ReadProgress } from "./progress.ts";

const run = <A>(effect: Effect.Effect<A, never, Scope.Scope>) => Effect.runPromise(Effect.scoped(effect));
const routeOf = (path: string): AppRoute => Option.getOrThrow(AppRoute.parse(path));

describe("LearnPage", () => {
  test("init reads the reader's progress (a browser Command), and the index shows it", () =>
    run(
      Effect.gen(function* () {
        const story = yield* Story.make(LearnPage, { route: routeOf("/learn") });
        story.expectExact(ReadProgress.make());
        story.resolve(ReadProgress, { solved: ["01-states"], viewed: ["02-nondeterminism"] });
        expect(story.model.progress).toEqual({ solved: ["01-states"], viewed: ["02-nondeterminism"] });
      }),
    ));

  test("the served index has no progress at all", async () => {
    const rendered = await Effect.runPromise(HtmlServer.renderToHtml(Page, { route: routeOf("/learn") }).pipe(Effect.provide(Router.static({ routes: AppRoute, url: "/learn" }))));
    expect(rendered.failures).toEqual([]);
    expect(rendered.html).not.toContain("learn-progress");
    expect(rendered.html).not.toContain("Not started");
    expect((rendered.html.match(/class="learn-row-link"/g) ?? []).length).toBe(8);
  });

  test("a read snapshot is the Model's progress", () =>
    run(
      Effect.gen(function* () {
        const story = yield* Story.make(LearnPage, { route: routeOf("/learn") });
        story.resolve(ReadProgress, { solved: [], viewed: [] });
        story.send(LearnPageMessage.CompletedReadProgress({ snapshot: { solved: ["05-deadlock"], viewed: [] } }));
        expect(story.model.progress.solved).toEqual(["05-deadlock"]);
      }),
    ));
});

describe("the lesson chapter", () => {
  test("the lesson's Next goes to the next chapter", () =>
    run(
      Effect.gen(function* () {
        const story = yield* Story.make(LearnPage, { route: routeOf("/learn/02-nondeterminism") });
        story.resolve(ReadProgress, { solved: [], viewed: [] });
        story.send(LearnPageMessage.RequestedNextChapter({ slug: "02-nondeterminism" }));
        expect(JSON.stringify(story.pending.map((pending) => pending.command.args))).toContain("03-invariants");
        story.resolve(Router.Push, "navigated");
      }),
    ));
});

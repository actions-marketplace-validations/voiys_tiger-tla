/**
 * The learn page on Effect UI: progress is read once in the browser (a Story) and shown in the index
 * without moving a row; the server renders none (golden parity is test/pages.test.ts).
 */
import { describe, expect, test } from "bun:test";
import { Effect, Fiber, Layer, Option, Stream, type Scope } from "effect";
import { KeyValueStore } from "effect/persistence";
import { Router } from "effect/ui";
import { HtmlServer } from "effect/ui/html";
import { Story } from "effect/ui/testing";

import { AppRoute } from "../../routes.ts";
import { LearnPage, LearnPageMessage, Page } from "./page.ts";
import { LEARN_CHAPTERS } from "./chapters/index.ts";
import { LEARN_PROGRESS_KEY, LearnProgress, MarkProgress, ProgressChanges, ReadProgress } from "./progress.ts";
import { WasmClient } from "../../wasm/WasmClient.ts";

const run = <A>(effect: Effect.Effect<A, never, Scope.Scope>) => Effect.runPromise(Effect.scoped(effect));
const routeOf = (path: string): AppRoute => Option.getOrThrow(AppRoute.parse(path));

describe("LearnPage", () => {
  test("init reads the reader's progress (a browser Command), and the index shows it", () =>
    run(
      Effect.gen(function* () {
        const story = yield* Story.make(LearnPage, { route: routeOf("/learn"), origin: "https://tiger-tla.test" });
        story.expectExact(ReadProgress.make());
        story.resolve(ReadProgress, { solved: ["01-states"], viewed: ["02-nondeterminism"] });
        expect(story.model.progress).toEqual({ solved: ["01-states"], viewed: ["02-nondeterminism"] });
      }),
    ));

  test("the served index has no progress at all", async () => {
    const rendered = await Effect.runPromise(HtmlServer.renderToHtml(Page, { route: routeOf("/learn"), origin: "https://tiger-tla.test" }).pipe(Effect.provide(Router.static({ routes: AppRoute, url: "/learn" })), Effect.provide(WasmClient.layer)));
    expect(rendered.failures).toEqual([]);
    expect(rendered.html).not.toContain("learn-progress");
    expect(rendered.html).not.toContain("Not started");
    expect((rendered.html.match(/class="learn-row-link"/g) ?? []).length).toBe(8);
  });

  test("a read snapshot is the Model's progress", () =>
    run(
      Effect.gen(function* () {
        const story = yield* Story.make(LearnPage, { route: routeOf("/learn"), origin: "https://tiger-tla.test" });
        story.resolve(ReadProgress, { solved: [], viewed: [] });
        story.send(LearnPageMessage.CompletedReadProgress({ snapshot: { solved: ["05-deadlock"], viewed: [] } }));
        expect(story.model.progress.solved).toEqual(["05-deadlock"]);
      }),
    ));
});

describe("marking progress", () => {
  test("a solved chapter asks MarkProgress, and the answer is the Model's progress", () =>
    run(
      Effect.gen(function* () {
        const story = yield* Story.make(LearnPage, { route: routeOf("/learn/05-deadlock"), origin: "https://tiger-tla.test" });
        story.resolve(ReadProgress, { solved: [], viewed: ["05-deadlock"] });
        story.send(LearnPageMessage.SolvedChapter({ slug: "05-deadlock" }));
        story.expectExact(MarkProgress.make({ slug: "05-deadlock", level: "solved" }));
        story.resolve(MarkProgress, { solved: ["05-deadlock"], viewed: ["05-deadlock"] });
        expect(story.model.progress).toEqual({ solved: ["05-deadlock"], viewed: ["05-deadlock"] });
      }),
    ));

  test("a viewed lesson asks MarkProgress at the viewed level", () =>
    run(
      Effect.gen(function* () {
        const story = yield* Story.make(LearnPage, { route: routeOf("/learn/02-nondeterminism"), origin: "https://tiger-tla.test" });
        story.resolve(ReadProgress, { solved: [], viewed: [] });
        story.send(LearnPageMessage.ViewedLesson({ slug: "02-nondeterminism" }));
        story.expectExact(MarkProgress.make({ slug: "02-nondeterminism", level: "viewed" }));
        story.resolve(MarkProgress, { solved: [], viewed: ["02-nondeterminism"] });
        expect(story.model.progress).toEqual({ solved: [], viewed: ["02-nondeterminism"] });
      }),
    ));
});

describe("the lesson chapter", () => {
  test("the lesson's Next goes to the next chapter", () =>
    run(
      Effect.gen(function* () {
        const story = yield* Story.make(LearnPage, { route: routeOf("/learn/02-nondeterminism"), origin: "https://tiger-tla.test" });
        story.resolve(ReadProgress, { solved: [], viewed: [] });
        story.send(LearnPageMessage.RequestedNextChapter({ slug: "02-nondeterminism" }));
        expect(JSON.stringify(story.pending.map((pending) => pending.command.args))).toContain("03-invariants");
        story.resolve(Router.Push, "navigated");
      }),
    ));
});

describe("every chapter's head", () => {
  test("is the same on all eight, the lesson's included: the breadcrumb, the title, the subtitle", async () => {
    for (const chapter of LEARN_CHAPTERS) {
      const url = `/learn/${chapter.slug}`;
      const { html, failures } = await Effect.runPromise(
        HtmlServer.renderToHtml(Page, { route: routeOf(url), origin: "https://tiger-tla.test" }).pipe(Effect.provide(Router.static({ routes: AppRoute, url })), Effect.provide(WasmClient.layer)),
      );
      expect(failures, chapter.slug).toEqual([]);
      const head = /<section[^>]*aria-labelledby="learn-chapter-title"[^>]*>([\s\S]*?)<\/section>/.exec(html)?.[1] ?? "";
      expect(head, chapter.slug).toContain('class="learn-crumbs-list"');
      expect(head, chapter.slug).toContain(`>Chapter ${chapter.index}</span>`);
      expect(head, chapter.slug).toMatch(new RegExp(`<h1[^>]*id="learn-chapter-title"[^>]*>${chapter.title}</h1>`));
      expect(head, chapter.slug).toContain(chapter.subtitle.replace(/`/g, ""));
    }
  });

  test("a lesson chapter carries its intro line twice, in the head and under the lesson (learn.css shows one: the second on a phone); an exercise chapter once", async () => {
    for (const chapter of LEARN_CHAPTERS) {
      const url = `/learn/${chapter.slug}`;
      const { html } = await Effect.runPromise(
        HtmlServer.renderToHtml(Page, { route: routeOf(url), origin: "https://tiger-tla.test" }).pipe(Effect.provide(Router.static({ routes: AppRoute, url })), Effect.provide(WasmClient.layer)),
      );
      const lesson = html.includes("learn-chapter--lesson");
      expect((html.match(/learn-intro--head/g) ?? []).length, chapter.slug).toBe(1);
      expect((html.match(/learn-intro--after/g) ?? []).length, chapter.slug).toBe(lesson ? 1 : 0);
      if (lesson) expect(html.indexOf("learn-intro--after"), chapter.slug).toBeGreaterThan(html.indexOf("learn-lesson-host"));
    }
  });

  test("chapter 1 says state, not snapshot, in its title", () => {
    expect(LEARN_CHAPTERS[0]?.title).toBe("States and steps");
    for (const chapter of LEARN_CHAPTERS) expect(`${chapter.title} ${chapter.subtitle} ${chapter.description}`, chapter.slug).not.toMatch(/snapshot/i);
  });

  test("each chapter's description is one written sentence under 155 characters, never cut", () => {
    for (const chapter of LEARN_CHAPTERS) {
      expect(chapter.description.length, chapter.slug).toBeLessThan(155);
      expect(chapter.description, chapter.slug).toMatch(/^[A-Z][^.…]*\.$/);
    }
  });
});

describe("progress from another tab", () => {
  test("the page listens while it is open and shows what another tab wrote, without a reload", () =>
    run(
      Effect.gen(function* () {
        const story = yield* Story.make(LearnPage, { route: routeOf("/learn"), origin: "https://tiger-tla.test" });
        story.resolve(ReadProgress, { solved: [], viewed: [] });
        expect(story.subscriptions).toContain("learn-progress-elsewhere");
        story.subscription("learn-progress-elsewhere", LearnPageMessage.ChangedProgressElsewhere({ snapshot: { solved: ["03-invariants"], viewed: [] } }));
        expect(story.model.progress).toEqual({ solved: ["03-invariants"], viewed: [] });
      }),
    ));

  test("a storage event on the progress key becomes a fresh snapshot read from the store; other keys are ignored", async () => {
    const target = new EventTarget();
    const saved = (globalThis as { window?: unknown }).window;
    (globalThis as { window?: unknown }).window = { addEventListener: target.addEventListener.bind(target), removeEventListener: target.removeEventListener.bind(target) };
    const storage = (key: string | null) => Object.assign(new Event("storage"), { key });
    const layer = ProgressChanges.layer.pipe(Layer.provideMerge(LearnProgress.layer), Layer.provideMerge(KeyValueStore.layerMemory));
    try {
      const first = await Effect.runPromise(
        Effect.gen(function* () {
          const progress = yield* ProgressChanges;
          const kv = yield* KeyValueStore.KeyValueStore;
          const fiber = yield* progress.changes.pipe(Stream.take(1), Stream.runCollect, Effect.forkChild);
          yield* Effect.sleep("1 millis");
          // Another tab solves chapter 5: an unrelated key first (ignored), then the progress key.
          yield* kv.set(LEARN_PROGRESS_KEY, JSON.stringify(["05-deadlock"]));
          target.dispatchEvent(storage("theme"));
          target.dispatchEvent(storage(LEARN_PROGRESS_KEY));
          return yield* Fiber.join(fiber);
        }).pipe(Effect.provide(layer)),
      );
      expect([...first]).toEqual([{ solved: ["05-deadlock"], viewed: [] }]);
    } finally {
      (globalThis as { window?: unknown }).window = saved;
    }
  });
});

/** The ⌘K search's update: a pick, a pick into a new tab (⌘/Ctrl+Enter, ⌘/Ctrl+click), a close. */
import { describe, expect, test } from "bun:test";
import { Effect } from "effect";
import { Story } from "effect/ui/testing";

import { OpenInNewTab, SearchEvents, SearchMessage, SearchNoDeps } from "./Search.ts";

const run = <A>(effect: Effect.Effect<A, never, import("effect").Scope.Scope>) => Effect.runPromise(Effect.scoped(effect));
const CLI = "doc:reference/cli";

describe("Search", () => {
  test("a pick asks the App to go there; typing and a category are the Model's", () =>
    run(
      Effect.gen(function* () {
        const story = (yield* Story.make(SearchNoDeps, {})).loaded("learn", []).loaded("presets", []);
        story.send(SearchMessage.TypedSearch({ query: "cli" })).send(SearchMessage.ChoseCategory({ category: "docs" }));
        expect(story.model).toMatchObject({ query: "cli", category: "docs", pressedForNewTab: null });
        story.send(SearchMessage.PickedResult({ key: CLI })).emitted(SearchEvents.Picked({ href: "/docs/reference/cli" }));
      }),
    ));

  test("⌘/Ctrl+Enter opens the result in a new tab and keeps the search", () =>
    run(
      Effect.gen(function* () {
        const story = (yield* Story.make(SearchNoDeps, {})).loaded("learn", []).loaded("presets", []);
        story
          .send(SearchMessage.PickedResultInNewTab({ key: CLI }))
          .expectExact(OpenInNewTab.make({ href: "/docs/reference/cli" }))
          .resolve(OpenInNewTab, SearchMessage.CompletedOpenInNewTab());
      }),
    ));

  test("a ⌘/Ctrl press before the kit's pick makes that pick a new tab; a plain press does not", () =>
    run(
      Effect.gen(function* () {
        const story = (yield* Story.make(SearchNoDeps, {})).loaded("learn", []).loaded("presets", []);
        story
          .send(SearchMessage.PressedResult({ key: CLI, newTab: true }))
          .send(SearchMessage.PickedResult({ key: CLI }))
          .expectExact(OpenInNewTab.make({ href: "/docs/reference/cli" }))
          .resolve(OpenInNewTab, SearchMessage.CompletedOpenInNewTab());
        expect(story.model.pressedForNewTab).toBeNull();
        story.send(SearchMessage.PressedResult({ key: CLI, newTab: false })).send(SearchMessage.PickedResult({ key: CLI })).emitted(SearchEvents.Picked({ href: "/docs/reference/cli" }));
      }),
    ));

  test("a close request is passed up", () =>
    run(
      Effect.gen(function* () {
        const story = (yield* Story.make(SearchNoDeps, {})).loaded("learn", []).loaded("presets", []);
        story.send(SearchMessage.RequestedClose()).emitted(SearchEvents.Closed());
      }),
    ));
});

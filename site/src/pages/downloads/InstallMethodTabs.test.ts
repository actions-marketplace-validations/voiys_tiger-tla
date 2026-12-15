/** The install tabs' messages and Commands (a Story). */
import { describe, expect, test } from "bun:test";
import { Effect, type Scope } from "effect";
import { Story } from "effect/ui/testing";

import { DetectInstallTab, InstallMethodTabs, InstallMethodTabsMessage, RememberInstallTab } from "./InstallMethodTabs.ts";

const run = <A>(effect: Effect.Effect<A, never, Scope.Scope>) => Effect.runPromise(Effect.scoped(effect));

describe("InstallMethodTabs", () => {
  test("the first render selects the server's tab, then the visitor's once the browser knows it", () =>
    run(
      Effect.gen(function* () {
        const story = yield* Story.make(InstallMethodTabs, { initialTab: "shell" });
        expect(story.model.tab).toBe("shell");
        story.expectExact(DetectInstallTab.make()).resolve(DetectInstallTab, InstallMethodTabsMessage.DetectedInstallTab({ tab: "homebrew" }));
        expect(story.model.tab).toBe("homebrew");
      }),
    ));

  test("a selection is the Model's and is remembered for the visit", () =>
    run(
      Effect.gen(function* () {
        const story = yield* Story.make(InstallMethodTabs, { initialTab: "shell" });
        story.resolve(DetectInstallTab, InstallMethodTabsMessage.DetectedInstallTab({ tab: "shell" }));
        story.send(InstallMethodTabsMessage.SelectedInstallTab({ tab: "npm" })).expectExact(RememberInstallTab.make({ tab: "npm" }));
        expect(story.model.tab).toBe("npm");
        story.resolve(RememberInstallTab, InstallMethodTabsMessage.CompletedRememberInstallTab());
      }),
    ));
});

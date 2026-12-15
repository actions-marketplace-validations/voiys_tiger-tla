/**
 * PlaygroundPage: Scenes of what the view draws. A Scene has no `send`, so every state is reached the way
 * the runtime reaches it: Commands resolve with the Message their body would return (the checker, the
 * check, the share), the editor and graph mounts report with `mounted`, the reader presses what the view
 * offers, and a kit child's event stands in with `childEmit`. The editor and the graph are empty
 * custom-element hosts, so only the markup around them is asserted.
 */
import { describe, expect, test } from "bun:test";
import { Effect } from "effect";
import { Component } from "effect/ui";
import { HtmlCommand } from "effect/ui/html";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Combobox, ComboboxEvents, Tabs as KitTabs, TabsEvents } from "effect/ui/kit";
import { Locator } from "effect/ui/testing";

import { TrackOverflow } from "../../components/ui/TrackOverflow.ts";
import { AppRoute } from "../../routes.ts";
import { CopyShareLink, CreateShare, GoStep, PeekChecker, ReadLink, RunCheck, WatchChecker } from "./commands.ts";
import { OPTION_TEXT, OPTIONS_STALE, SHARE, STALE_NOTE, WAIT_REASON, GRAPH_BEFORE, EDITOR_HINT } from "./copy.ts";
import { START_EXAMPLES, fileNames, ruleOf, startExampleById } from "./examples.ts";
import { PlaygroundMessage as Msg } from "./messages.ts";
import type { Summary } from "./model.ts";
import { PlaygroundPageNoDeps } from "./PlaygroundPage.ts";
import { AttachEditor, AttachGraph } from "./studioService.ts";
import { PG_IDS } from "./views.ts";

// ---------------------------------------------------------------------------
// The two routes that need no query data, and the Start here example each one loads
// ---------------------------------------------------------------------------

const BARE = AppRoute.Playground({ search: {} });
const LEASE = AppRoute.Playground({ search: { preset: "lease" } });

const oversell = startExampleById("oversell");
const lease = startExampleById("lease");
if (oversell === undefined || lease === undefined) throw new Error("the Start here examples oversell and lease are gone");

// ---------------------------------------------------------------------------
// Reaching a state
// ---------------------------------------------------------------------------

type Scene = HtmlScene.Steps<typeof PlaygroundPageNoDeps>;

/**
 * `init`: the page asks whether the checker is warm and starts loading it; a bare /playground also reads a
 * `#` link. The checker comes in, and the mounts the first frame starts are acknowledged. With
 * `editor: "ready"` the editor mount reports `ReadiedEditor`; otherwise it keeps loading.
 */
const open = (route: AppRoute, editor: "loading" | "ready") =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(PlaygroundPageNoDeps, { route, origin: "https://tiger-tla.test" });
    // The page always asks for every example (it serves them as links); a test loads them when it needs them.
    scene.keepPending("presets");
    scene.resolve(PeekChecker, Msg.PeekedChecker({ warm: false })).resolve(WatchChecker, Msg.LoadedChecker());
    if (route._tag === "Playground" && route.search.preset === undefined) scene.resolve(ReadLink, Msg.ReadLink({ link: { _tag: "None" } }));
    const files = (route._tag === "Playground" && route.search.preset === "lease" ? lease : oversell).buggy;
    if (editor === "ready") scene.mounted(AttachEditor, Msg.ReadiedEditor());
    else scene.expectMount(AttachEditor({ tla: files.tla, cfg: files.cfg }));
    return scene.expectMount(TrackOverflow({ region: false })).expectMount(TrackOverflow({ region: true })).expectMount(AttachGraph());
  });

/** What `summarize` keeps of a finished check: a broken rule with a four-state trace. */
const violated = (rule: string): Summary => ({
  status: "invariant",
  exitCode: 12,
  distinct: 12,
  generated: 31,
  depth: 4,
  elapsedMs: 3.2,
  violatedName: rule,
  message: null,
  errorFile: null,
  errorLine: null,
  errorCol: null,
  traceSteps: 4,
  traceKind: "invariant",
  stateCount: 12,
  symbolicActive: false,
  symbolicProved: false,
  symbolicK: null,
  symmetryActive: false,
  symmetryFallback: null,
  pluscal: false,
  trace: {
    vars: ["stock", "charged"],
    rows: [
      { action: null, values: { stock: "1", charged: "{}" } },
      { action: "ReadStock(alice)", values: { stock: "1", charged: "{}" } },
      { action: "ReadStock(bob)", values: { stock: "1", charged: "{}" } },
      { action: "Checkout(alice)", values: { stock: "0", charged: "{alice}" } },
    ],
    loopTo: null,
  },
});

const passed: Summary = { ...violated("x"), status: "ok", exitCode: 0, violatedName: null, traceSteps: 0, traceKind: null, trace: null };

/** The reader presses Check, and the checker answers the run it was given (`seq` 1). */
const check = (scene: Scene, summary: Summary) => {
  scene
    .click(button("Check"))
    .expectExact(RunCheck)
    .resolve(RunCheck, Msg.CompletedCheck({ seq: 1, summary, figure: null }));
  // A trace draws its table in a scroll region, which tracks its overflow.
  return summary.trace === null ? scene : scene.expectMount(byClass("pg-table-scroll"), TrackOverflow({ region: false }));
};

/**
 * The result's polite-region line is a Command that answers nothing; the test names it and lets it go.
 * (Every check announces its result.)
 */
const settleAnnouncement = (scene: Scene) => {
  const [announce, ...rest] = scene.pending;
  if (announce === undefined || rest.length > 0) throw new Error(`expected one Command (the announcement), found ${scene.pending.length}`);
  // An issued Command's result type is `never` once mapped to a noop; `Noop` is what its body returns.
  return scene.resolve(announce.command, Component.noop as never);
};

// ---------------------------------------------------------------------------
// Locators
// ---------------------------------------------------------------------------

const button = (name: string | RegExp) => HtmlLocator.role("button", { name });
const byId = (id: string) => Locator.attr("id", id);
const byClass = Locator.className;
const exampleButton = byId(PG_IDS.exampleButton);

/** Every id the drawn tree has, and every id its ARIA attributes name. */
const referencesOf = (root: Locator.Node) => {
  const ids = new Set<string>();
  const named: Array<{ readonly from: string; readonly attr: string; readonly id: string }> = [];
  const walk = (node: Locator.Node) => {
    const attrs = node.attrs ?? {};
    if (attrs.id !== undefined) ids.add(attrs.id);
    for (const attr of ["aria-labelledby", "aria-describedby", "aria-controls"] as const) {
      const value = attrs[attr];
      if (value === undefined) continue;
      for (const id of value.split(/\s+/).filter((part) => part !== "")) named.push({ from: `<${node.tag ?? "?"}${attrs.id === undefined ? "" : `#${attrs.id}`}>`, attr, id });
    }
    for (const child of node.children ?? []) walk(child);
  };
  walk(root);
  return { ids, named };
};

/** Every `aria-labelledby`, `aria-describedby` and `aria-controls` points at an id in the drawn tree. */
const expectNamedIdsExist = (scene: Scene) => {
  const { ids, named } = referencesOf(scene.root);
  expect(named.length).toBeGreaterThan(0);
  const dangling = named.filter((reference) => !ids.has(reference.id)).map((reference) => `${reference.from} ${reference.attr}="${reference.id}"`);
  expect(dangling).toEqual([]);
  return scene;
};

const run = <A>(effect: Effect.Effect<A, never, import("effect").Scope.Scope>) => Effect.runPromise(Effect.scoped(effect));

// ---------------------------------------------------------------------------

describe("PlaygroundPage first frame", () => {
  test("the toolbar while the editor loads: the controls that need it are off and name why", () =>
    run(
      Effect.gen(function* () {
        const scene = yield* open(BARE, "loading");
        scene
          .expect(HtmlLocator.role("heading", { name: "Playground", level: 1 }))
          .toExist()
          .expect(HtmlLocator.role("group", { name: "Playground controls" }))
          .toExist()
          .expect(exampleButton)
          .toHaveAttributes({ "aria-describedby": "pg-wait-reason", "aria-disabled": "true", "aria-haspopup": "dialog", "aria-expanded": "false" })
          .expect(exampleButton)
          .toHaveAttribute("aria-disabled", "true")
          .expect(exampleButton)
          .toHaveAccessibleName(`Example: ${oversell.title}`)
          .expect(byId("pg-wait-reason"))
          .toHaveText(WAIT_REASON)
          .expect(button("Check"))
          .toHaveAttributes({ "aria-describedby": "pg-wait-reason", "aria-keyshortcuts": "Control+Enter Meta+Enter" })
          .expect(button("Check"))
          .toHaveAttribute("aria-disabled", "true")
          .expect(button("Share"))
          .toHaveAttributes({ "aria-describedby": "pg-wait-reason", "aria-haspopup": "dialog" })
          .expect(button("Share"))
          .toHaveAttribute("aria-disabled", "true")
          // Options needs no editor.
          .expect(button("Options"))
          .toHaveAttribute("aria-disabled", false)
          .expect(button("Options"))
          .toHaveAttributes({ "aria-expanded": "false", "aria-controls": PG_IDS.options, "aria-describedby": false })
          .expect(byId(PG_IDS.caption))
          .toHaveText(oversell.description);
        expectNamedIdsExist(scene);
      }),
    ));

  test("the toolbar once the editor is in: the wait reason is gone and Check, Share and the example button work", () =>
    run(
      Effect.gen(function* () {
        const scene = yield* open(BARE, "ready");
        scene
          .expect(byId("pg-wait-reason"))
          .toHaveText("")
          .expect(exampleButton)
          .toHaveAttribute("aria-disabled", false)
          .expect(exampleButton)
          .toHaveAttributes({ "aria-describedby": false })
          .expect(button("Check"))
          .toHaveAttribute("aria-disabled", false)
          .expect(button("Check"))
          .toHaveAttribute("aria-describedby", false)
          .expect(button("Share"))
          .toHaveAttribute("aria-disabled", false);
        expectNamedIdsExist(scene);
      }),
    ));

  test("the Spec and Config tabs over one panel the selected tab labels", () =>
    run(
      Effect.gen(function* () {
        const scene = yield* open(BARE, "loading");
        const tla = byId("pg-tab-tla");
        const cfg = byId("pg-tab-cfg");
        const panel = byId(PG_IDS.editorPanel);
        scene
          .expect(HtmlLocator.role("tablist", { name: "Files" }))
          .toExist()
          .expect(HtmlLocator.role("tab", { name: "Spec" }))
          .toHaveAttributes({ id: "pg-tab-tla", "aria-selected": "true", "aria-controls": PG_IDS.editorPanel })
          .expect(HtmlLocator.role("tab", { name: "Config" }))
          .toHaveAttributes({ id: "pg-tab-cfg", "aria-selected": "false", "aria-controls": PG_IDS.editorPanel })
          .expect(tla)
          .toExist()
          .expect(cfg)
          .toExist()
          .expect(HtmlLocator.role("tabpanel"))
          .toHaveAttributes({ id: PG_IDS.editorPanel, "aria-labelledby": "pg-tab-tla", "data-tab": "tla" })
          .expect(panel)
          .toExist()
          .expect(byId(PG_IDS.editorHint))
          .toHaveText(EDITOR_HINT);
        expectNamedIdsExist(scene);
      }),
    ));

  test("the spec is served as lines before the editor is ready, and gone after ReadiedEditor", () =>
    run(
      Effect.gen(function* () {
        const scene = yield* open(BARE, "loading");
        const names = fileNames(oversell.buggy);
        const lines = oversell.buggy.tla.replace(/\n$/, "").split("\n");
        scene
          .expect(byClass("pg-static-file"))
          .toHaveCount(2)
          .expect(Locator.inside(Locator.attr("data-file", "tla"), byClass("pg-static-line")))
          .toHaveCount(lines.length)
          .expect(Locator.inside(Locator.attr("data-file", "tla"), byClass("pg-static-name")))
          .toHaveText(names.tla)
          .expect(Locator.inside(Locator.attr("data-file", "cfg"), byClass("pg-static-name")))
          .toHaveText(names.cfg)
          .expect(Locator.inside(Locator.attr("data-file", "tla"), Locator.text(`MODULE ${oversell.buggy.module}`, { exact: false })))
          .toExist()
          // The first line's number, then its text.
          .expect(Locator.inside(Locator.attr("data-file", "tla"), byClass("pg-static-ln")))
          .toHaveCount(lines.length);
        scene
          .mounted(AttachEditor, Msg.ReadiedEditor())
          .expect(byClass("pg-static-file"))
          .toBeAbsent()
          .expect(byClass("pg-static-line"))
          .toBeAbsent()
          // The host element the editor draws into stays.
          .expect(Locator.tag("tiger-editor"))
          .toHaveAttribute("class", "pg-editor-cm")
          .expect(byId("pg-wait-reason"))
          .toHaveText("");
      }),
    ));

  test("the result pane: its data-result, its heading and what it says before a check", () =>
    run(
      Effect.gen(function* () {
        const scene = yield* open(BARE, "loading");
        scene
          // The checker is in and the editor is not: still loading.
          .expect(byClass("pg"))
          .toHaveAttribute("data-result", "loading")
          .expect(byId(PG_IDS.result))
          .toHaveAttributes({ "data-result": "loading", "aria-labelledby": PG_IDS.resultHeading })
          .expect(HtmlLocator.role("heading", { name: "Result", level: 2 }))
          .toHaveAttributes({ id: PG_IDS.resultHeading, tabindex: "-1" })
          .expect(byClass("pg-nojs"))
          .toExist()
          .mounted(AttachEditor, Msg.ReadiedEditor())
          .expect(byClass("pg"))
          .toHaveAttribute("data-result", "notChecked")
          .expect(byId(PG_IDS.result))
          .toHaveAttribute("data-result", "notChecked")
          .expect(Locator.inside(byClass("pg-before-tag"), Locator.text("NOT CHECKED")))
          .toExist();
      }),
    ));

  test("the state graph section has its heading, its summary and the empty graph host", () =>
    run(
      Effect.gen(function* () {
        const scene = yield* open(BARE, "ready");
        scene
          .expect(HtmlLocator.role("heading", { name: "State graph", level: 2 }))
          .toHaveAttribute("id", PG_IDS.graphHeading)
          .expect(byClass("pg-graph"))
          .toHaveAttributes({ "aria-labelledby": PG_IDS.graphHeading, "data-has-path": false })
          .expect(byId(PG_IDS.graphSummary))
          .toHaveText(GRAPH_BEFORE)
          // Nothing is drawn before a check: the frame is hidden, the host is empty.
          .expect(byClass("pg-graph-frame"))
          .toHaveAttribute("hidden", "")
          .expect(HtmlLocator.role("region", { name: "State graph drawing", hidden: true }))
          .toHaveAttributes({ "aria-describedby": PG_IDS.graphSummary, tabindex: "0" })
          .expect(Locator.tag("tiger-graph"))
          .toHaveAttribute("class", "pg-graph-host")
          .expect(byClass("pg-legend"))
          .toBeAbsent();
        expectNamedIdsExist(scene);
      }),
    ));

  test("a Start here route names its example in the toolbar and the editor's files", () =>
    run(
      Effect.gen(function* () {
        const scene = yield* open(LEASE, "loading");
        const names = fileNames(lease.buggy);
        scene
          .expect(exampleButton)
          .toHaveAccessibleName(`Example: ${lease.title}`)
          .expect(byId(PG_IDS.caption))
          .toHaveText(lease.description)
          .expect(Locator.inside(Locator.attr("data-file", "tla"), byClass("pg-static-name")))
          .toHaveText(names.tla);
      }),
    ));
});

describe("PlaygroundPage tabs", () => {
  test("the selected tab follows SelectedTab, and the panel is labelled by it", () =>
    run(
      Effect.gen(function* () {
        const scene = yield* open(BARE, "ready");
        scene
          .childEmit(KitTabs, "pg", TabsEvents.Selected({ value: "cfg", activationDirection: "none" }))
          .expect(HtmlLocator.role("tab", { name: "Config" }))
          .toHaveAttribute("aria-selected", "true")
          .expect(HtmlLocator.role("tab", { name: "Spec" }))
          .toHaveAttribute("aria-selected", "false")
          .expect(HtmlLocator.role("tabpanel"))
          .toHaveAttributes({ "aria-labelledby": "pg-tab-cfg", "data-tab": "cfg" });
        expectNamedIdsExist(scene);
        scene
          .childEmit(KitTabs, "pg", TabsEvents.Selected({ value: "tla", activationDirection: "none" }))
          .expect(HtmlLocator.role("tab", { name: "Spec" }))
          .toHaveAttribute("aria-selected", "true")
          .expect(HtmlLocator.role("tabpanel"))
          .toHaveAttributes({ "aria-labelledby": "pg-tab-tla", "data-tab": "tla" });
        expectNamedIdsExist(scene);
      }),
    ));

  test("the files still stand under the editor while it loads, whichever tab is selected", () =>
    run(
      Effect.gen(function* () {
        const scene = yield* open(BARE, "loading");
        scene
          .childEmit(KitTabs, "pg", TabsEvents.Selected({ value: "cfg", activationDirection: "none" }))
          .expect(HtmlLocator.role("tabpanel"))
          .toHaveAttribute("data-tab", "cfg")
          .expect(byClass("pg-static-file"))
          .toHaveCount(2);
      }),
    ));
});

describe("PlaygroundPage result", () => {
  test("a violated check on a Start here example tells the example's story, with a table row per step", () =>
    run(
      Effect.gen(function* () {
        const scene = yield* open(LEASE, "ready");
        const rule = ruleOf(lease.buggy.cfg);
        if (rule === null) throw new Error("the lease example's config names no INVARIANT");
        check(scene, violated(rule));
        settleAnnouncement(scene);
        scene
          .expect(byClass("pg"))
          .toHaveAttribute("data-result", "violated")
          .expect(byId(PG_IDS.result))
          .toHaveAttributes({ "data-result": "violated", "data-story": "" })
          .expect(Locator.inside(byClass("pg-verdict"), Locator.text("VIOLATED")))
          .toExist()
          .expect(byClass("pg-story"))
          .toHaveText(`${lease.violatedSentence} Step through to see how.`)
          .expect(button("Try the fix"))
          .toExist()
          // The story's table: Start and one row per step, the last one marked as the broken rule.
          .expect(Locator.attr("data-step"))
          .toHaveCount(4)
          .expect(Locator.attr("data-step", "0"))
          .toHaveText(/^Start/)
          .expect(Locator.attr("data-step", "3"))
          .toHaveText(/Step 3.*Checkout\(alice\).*Rule broken/)
          .expect(Locator.attr("data-violated"))
          .toHaveAttribute("data-step", "3")
          // Details holds the paragraph and the counts, open on a wide screen.
          .expect(byClass("pg-details"))
          .toExist()
          .expect(Locator.inside(byClass("pg-details"), byClass("pg-count")))
          .toHaveCount(4)
          .expect(Locator.inside(byClass("pg-details"), Locator.text("is broken after 3 steps.", { exact: false })))
          .toExist();
        expectNamedIdsExist(scene);
      }),
    ));

  test("a violated check on another spec tells it the general way: its tag, the counts and the trace table", () =>
    run(
      Effect.gen(function* () {
        const scene = yield* open(BARE, "ready");
        // A rule the example's config does not name: no story, the general trace view.
        check(scene, violated("SomeOtherRule"));
        settleAnnouncement(scene);
        scene
          .expect(byId(PG_IDS.result))
          .toHaveAttributes({ "data-result": "violated", "data-story": false })
          .expect(Locator.inside(byClass("pg-verdict"), Locator.text("VIOLATED")))
          .toExist()
          .expect(Locator.inside(byClass("pg-verdict-text"), Locator.tag("code")))
          .toHaveText("SomeOtherRule")
          .expect(Locator.inside(byClass("pg-counts"), Locator.text("States checked")))
          .toExist()
          .expect(byClass("pg-count"))
          .toHaveCount(4)
          .expect(HtmlLocator.role("heading", { name: "Trace", level: 3 }))
          .toHaveAttribute("id", PG_IDS.traceHeading)
          .expect(byClass("pg-trace-lead"))
          .toHaveText("Step through to see how.")
          .expect(HtmlLocator.role("table"))
          .toExist()
          .expect(Locator.inside(Locator.tag("thead"), Locator.tag("th")))
          .toHaveCount(3)
          .expect(Locator.attr("data-step"))
          .toHaveCount(4)
          .expect(Locator.attr("data-step", "1"))
          .toHaveText(/Step 1.*ReadStock\(alice\)/)
          .expect(Locator.attr("data-violated"))
          .toHaveAttribute("data-step", "3")
          // The one value that changes in the first step of the trace is marked for a screen reader too.
          .expect(Locator.attr("data-changed"))
          .toHaveCount(2);
        expectNamedIdsExist(scene);
      }),
    ));

  test("the stepper's position shows the last step, and moving the trace changes it", () =>
    run(
      Effect.gen(function* () {
        const scene = yield* open(BARE, "ready");
        check(scene, violated("SomeOtherRule"));
        settleAnnouncement(scene);
        const position = byClass("pg-position");
        scene
          .expect(position)
          .toHaveText("Step 3 of 3")
          .expect(Locator.attr("aria-current", "step"))
          .toHaveAttribute("data-step", "3")
          .expect(button("Next step"))
          .toHaveAttribute("aria-disabled", "true")
          .expect(button("Last step"))
          .toHaveAttribute("aria-disabled", "true")
          .expect(button("Previous step"))
          .toHaveAttribute("aria-disabled", false);
        // Pressing a step button asks the page to move the trace (the graph and the table follow).
        scene.click(button("Previous step")).expectExact(GoStep).resolve(GoStep, Component.noop);
        // The graph reports where it moved: the reader's step is news, so the page says it.
        scene.mounted(AttachGraph, Msg.MovedStep({ index: 2, source: "reader" }));
        settleAnnouncement(scene);
        scene
          .expect(position)
          .toHaveText("Step 2 of 3")
          .expect(Locator.attr("aria-current", "step"))
          .toHaveAttribute("data-step", "2")
          .expect(button("Next step"))
          .toHaveAttribute("aria-disabled", false)
          .expect(button("Replay"))
          .toBeAbsent()
          .expect(button("Play"))
          .toExist();
        scene.mounted(AttachGraph, Msg.MovedStep({ index: 0, source: "reader" }));
        settleAnnouncement(scene);
        scene
          .expect(position)
          .toHaveText("Start")
          .expect(Locator.attr("aria-current", "step"))
          .toHaveAttribute("data-step", "0")
          .expect(button("First step"))
          .toHaveAttribute("aria-disabled", "true")
          .expect(button("Previous step"))
          .toHaveAttribute("aria-disabled", "true");
        expectNamedIdsExist(scene);
      }),
    ));

  test("with focus in the trace table, Up, Down, Home and End step, and a click on a row goes to that step", () =>
    run(
      Effect.gen(function* () {
        const scene = yield* open(BARE, "ready");
        check(scene, violated("SomeOtherRule"));
        settleAnnouncement(scene);
        const table = HtmlLocator.role("region", { name: "Trace table" });
        scene.keydown(table, "ArrowUp").expectExact(GoStep).resolve(GoStep, Component.noop);
        scene.keydown(table, "Home").expectExact(GoStep).resolve(GoStep, Component.noop);
        // Left and Right are left to scroll a wide table.
        scene.keydown(table, "ArrowLeft").expectIgnored();
        scene.click(Locator.attr("data-step", "1")).expectExact(GoStep).resolve(GoStep, Component.noop);
      }),
    ));

  test("the arrow keys and End on the stepper ask to move the trace", () =>
    run(
      Effect.gen(function* () {
        const scene = yield* open(BARE, "ready");
        check(scene, violated("SomeOtherRule"));
        settleAnnouncement(scene);
        scene.keydown(button("Previous step"), "ArrowLeft").expectExact(GoStep).resolve(GoStep, Component.noop);
        scene.keydown(button("Replay"), "Home").expectExact(GoStep).resolve(GoStep, Component.noop);
        // The trace has not moved yet (the graph answers with MovedStep), so the page still shows the last step.
        scene.expect(byClass("pg-position")).toHaveText("Step 3 of 3");
      }),
    ));

  test("a passed check has no trace, and the graph section says every state found", () =>
    run(
      Effect.gen(function* () {
        const scene = yield* open(BARE, "ready");
        check(scene, passed);
        settleAnnouncement(scene);
        scene
          .expect(byId(PG_IDS.result))
          .toHaveAttribute("data-result", "passed")
          .expect(Locator.inside(byClass("pg-verdict"), Locator.text("PASSED")))
          .toExist()
          .expect(byClass("pg-trace"))
          .toBeAbsent()
          .expect(byClass("pg-position"))
          .toBeAbsent()
          .expect(byId(PG_IDS.graphSummary))
          .toHaveText("12 states found. None of them breaks a rule.")
          // The drawing is shown, and there is no path to colour.
          .expect(byClass("pg-graph-frame"))
          .toHaveAttribute("hidden", false)
          .expect(byClass("pg-legend"))
          .toBeAbsent();
        expectNamedIdsExist(scene);
      }),
    ));

  test("the graph section of a violated check explains the highlighted path and draws its legend", () =>
    run(
      Effect.gen(function* () {
        const scene = yield* open(BARE, "ready");
        check(scene, violated("SomeOtherRule"));
        settleAnnouncement(scene);
        scene
          .expect(byClass("pg-graph"))
          .toHaveAttribute("data-has-path", "")
          .expect(byId(PG_IDS.graphSummary))
          .toHaveText("12 states found. The highlighted path is the shortest one that breaks the rule.")
          .expect(byClass("pg-legend"))
          .toExist()
          .expect(Locator.inside(byClass("pg-legend"), Locator.tag("li")))
          .toHaveCount(2)
          .expect(byClass("pg-graph-frame"))
          .toHaveAttribute("hidden", false)
          // 4 levels deep: 4 * 150 + 160.
          .expect(Locator.tag("tiger-graph"))
          .toHaveAttribute("style", "--pg-graph-min:760px");
      }),
    ));

  test("a failed check says so and offers no trace", () =>
    run(
      Effect.gen(function* () {
        const scene = yield* open(BARE, "ready");
        scene.click(button("Check")).expectExact(RunCheck).resolve(RunCheck, Msg.FailedCheck({ seq: 1, message: "out of memory" }));
        settleAnnouncement(scene);
        scene
          .expect(byId(PG_IDS.result))
          .toHaveAttribute("data-result", "checkFailed")
          .expect(Locator.inside(byClass("pg-verdict"), Locator.text("ERROR")))
          .toExist()
          .expect(byClass("pg-verdict-text"))
          .toHaveText(/out of memory/)
          .expect(byClass("pg-trace"))
          .toBeAbsent();
      }),
    ));

  test("an edit after a check marks the result as out of date", () =>
    run(
      Effect.gen(function* () {
        const scene = yield* open(BARE, "ready");
        check(scene, violated("SomeOtherRule"));
        settleAnnouncement(scene);
        scene.expect(byClass("pg-stale")).toBeAbsent();
        scene
          .mounted(AttachEditor, Msg.ChangedSpec({ file: "tla", text: `${oversell.buggy.tla}\n\\* edited\n` }))
          .expect(byClass("pg-stale"))
          .toHaveText(STALE_NOTE)
          // The example button says so, too.
          .expect(Locator.inside(exampleButton, byClass("pg-title-mark")))
          .toHaveText("· edited");
      }),
    ));
});

describe("PlaygroundPage options", () => {
  const flag = (name: keyof typeof OPTION_TEXT) => HtmlLocator.role("checkbox", { name: OPTION_TEXT[name].label });

  test("the panel is hidden until Options is pressed, then holds three checkboxes with their hints", () =>
    run(
      Effect.gen(function* () {
        const scene = yield* open(BARE, "loading");
        scene
          .expect(byId(PG_IDS.options))
          .toHaveAttribute("hidden", "")
          .expect(button("Options"))
          .toHaveAttribute("aria-expanded", "false")
          .click(button("Options"))
          .expect(byId(PG_IDS.options))
          .toHaveAttribute("hidden", false)
          .expect(button("Options"))
          .toHaveAttributes({ "aria-expanded": "true", "aria-controls": PG_IDS.options })
          .expect(HtmlLocator.role("list", { name: "Checker options" }))
          .toExist()
          .expect(HtmlLocator.role("checkbox"))
          .toHaveCount(3);
        for (const name of ["deadlock", "symbolic", "symmetry"] as const) {
          scene
            .expect(flag(name))
            .toHaveAttributes({ id: `pg-opt-${name}`, "aria-describedby": `pg-opt-${name}-hint` })
            .expect(byId(`pg-opt-${name}-hint`))
            .toHaveText(OPTION_TEXT[name].hint);
        }
        // Only the deadlock check is on by default.
        scene.expect(flag("deadlock")).toBeChecked().expect(flag("symbolic")).toBeChecked(false).expect(flag("symmetry")).toBeChecked(false);
        expectNamedIdsExist(scene);
        scene.click(button("Options")).expect(byId(PG_IDS.options)).toHaveAttribute("hidden", "").expect(button("Options")).toHaveAttribute("aria-expanded", "false");
      }),
    ));

  test("a checkbox follows ToggledFlag, one flag at a time", () =>
    run(
      Effect.gen(function* () {
        const scene = yield* open(BARE, "ready");
        scene
          .click(button("Options"))
          .click(flag("symbolic"))
          .expect(flag("symbolic"))
          .toBeChecked()
          .expect(flag("deadlock"))
          .toBeChecked()
          .expect(flag("symmetry"))
          .toBeChecked(false)
          .click(flag("deadlock"))
          .expect(flag("deadlock"))
          .toBeChecked(false)
          .expect(flag("symbolic"))
          .toBeChecked()
          .click(flag("symbolic"))
          .expect(flag("symbolic"))
          .toBeChecked(false)
          // No result yet, so nothing is out of date.
          .expect(Locator.text(OPTIONS_STALE))
          .toBeAbsent();
      }),
    ));

  test("a flag changed after a check says Check must run again, and the check takes the flags", () =>
    run(
      Effect.gen(function* () {
        const scene = yield* open(BARE, "ready");
        check(scene, violated("SomeOtherRule"));
        settleAnnouncement(scene);
        scene
          .click(button("Options"))
          .expect(Locator.text(OPTIONS_STALE))
          .toBeAbsent()
          .click(flag("symmetry"))
          .expect(flag("symmetry"))
          .toBeChecked()
          .expect(Locator.text(OPTIONS_STALE))
          .toExist()
          .expect(byClass("pg-stale"))
          .toHaveText(STALE_NOTE);
        scene.click(button("Check")).expectExact(RunCheck);
        const [issued] = scene.pending;
        expect(issued?.command.args).toMatchObject({ flags: { deadlock: true, symbolic: false, symmetry: true } });
        scene.resolve(RunCheck, Msg.CompletedCheck({ seq: 2, summary: violated("SomeOtherRule"), figure: null }));
        scene.expectMount(byClass("pg-table-scroll"), TrackOverflow({ region: false }));
        settleAnnouncement(scene);
        scene.expect(Locator.text(OPTIONS_STALE)).toBeAbsent().expect(byClass("pg-stale")).toBeAbsent();
      }),
    ));
});

describe("PlaygroundPage share", () => {
  const dialog = HtmlLocator.role("dialog", { name: SHARE.title });
  const titleField = HtmlLocator.role("textbox", { name: SHARE.titleLabel });

  test("Share opens a dialog titled Share with the Title field filled from the example", () =>
    run(
      Effect.gen(function* () {
        const scene = yield* open(BARE, "ready");
        scene.expect(dialog).toBeAbsent();
        scene
          .click(button("Share"))
          .expect(dialog)
          .toHaveAttributes({ "aria-modal": "true", "aria-labelledby": "pg-share-h", "aria-describedby": "pg-share-what" })
          .expect(HtmlLocator.role("heading", { name: SHARE.title }))
          .toHaveAttribute("id", "pg-share-h")
          .expect(byId("pg-share-what"))
          .toHaveText(SHARE.what)
          .expect(titleField)
          .toHaveValue(oversell.title)
          .expect(titleField)
          .toHaveAttributes({ id: "pg-share-title", placeholder: oversell.buggy.module })
          .expect(Locator.text(SHARE.titleHint))
          .toExist()
          .expect(button(SHARE.create))
          .toHaveAttribute("aria-disabled", false)
          .expect(button(SHARE.cancel))
          .toExist()
          // Not made yet: no link, no Copy.
          .expect(button(SHARE.copy))
          .toBeAbsent()
          .expect(byId("pg-share-link"))
          .toBeAbsent();
        expectNamedIdsExist(scene);
      }),
    ));

  test("typing a title reaches the field, and Cancel closes the dialog", () =>
    run(
      Effect.gen(function* () {
        const scene = yield* open(BARE, "ready");
        scene
          .click(button("Share"))
          .type(titleField, "My double sale")
          .expect(titleField)
          .toHaveValue("My double sale")
          .click(button(SHARE.cancel))
          .expect(dialog)
          .toBeAbsent();
      }),
    ));

  test("Create link asks for the share and holds the form while it posts", () =>
    run(
      Effect.gen(function* () {
        const scene = yield* open(BARE, "ready");
        scene.click(button("Share")).type(titleField, "My double sale").click(button(SHARE.create)).expectExact(CreateShare);
        const [issued] = scene.pending;
        expect(issued?.command.args).toMatchObject({ title: "My double sale", presetId: "oversell", tla: oversell.buggy.tla, cfg: oversell.buggy.cfg });
        scene
          .expect(button(SHARE.creating))
          .toHaveAttribute("aria-disabled", "true")
          .expect(titleField)
          .toHaveAttribute("aria-disabled", "true")
          .resolve(CreateShare, Msg.FailedCreateShare({ message: "The share service is down." }))
          // A failed post keeps the form and says why.
          .expect(dialog)
          .toExist()
          .expect(Locator.text("The share service is down.", { exact: false }))
          .toExist()
          .expect(button(SHARE.create))
          .toHaveAttribute("aria-disabled", false);
      }),
    ));

  test("a created share shows the link and the Copy button, and copying says whether it worked", () =>
    run(
      Effect.gen(function* () {
        const scene = yield* open(BARE, "ready");
        const url = "https://tiger-tla.dev/p/k3vQ9xT2mW";
        scene.click(button("Share")).click(button(SHARE.create)).expectExact(CreateShare);
        scene.resolve(CreateShare, Msg.CreatedShare({ id: "k3vQ9xT2mW", url, title: oversell.title }));
        // The page copies the link and moves to /p/k3vQ9xT2mW.
        expect(scene.pending.map((pending) => pending.command.name)).toContain("playground/CopyShareLink");
        scene.resolve(CopyShareLink, Msg.CopiedLink({ ok: true }));
        const [navigation, ...rest] = scene.pending;
        if (navigation === undefined || rest.length > 0) throw new Error(`expected the navigation, found ${scene.pending.length} Commands`);
        scene.resolve(navigation.command, Component.noop as never);
        scene
          .expect(dialog)
          .toExist()
          .expect(byClass("pg-share-status"))
          .toHaveAttribute("role", "status")
          .expect(byClass("pg-share-status"))
          .toHaveText(SHARE.created.copied)
          .expect(HtmlLocator.role("textbox", { name: SHARE.link }))
          .toHaveValue(url)
          .expect(HtmlLocator.role("textbox", { name: SHARE.link }))
          .toHaveAttributes({ id: "pg-share-link", readonly: "" })
          .expect(button(SHARE.copy))
          .toHaveAttribute("id", "pg-share-copy")
          .expect(button(SHARE.close))
          .toExist()
          // The title form is gone.
          .expect(titleField)
          .toBeAbsent()
          .expect(button(SHARE.create))
          .toBeAbsent();
        expectNamedIdsExist(scene);
        scene.click(button(SHARE.copy)).expectExact(CopyShareLink).resolve(CopyShareLink, Msg.CopiedLink({ ok: false }));
        scene.expect(byClass("pg-share-status")).toHaveText(SHARE.created.failed);
        // The clipboard said no: the link is focused and selected for the reader to copy.
        scene.resolve(HtmlCommand.Focus, { found: true }).resolve(HtmlCommand.Select, { found: true });
        scene.click(button(SHARE.close)).expect(dialog).toBeAbsent();
      }),
    ));
});

describe("PlaygroundPage picker", () => {
  const picker = HtmlLocator.role("dialog", { name: "Pick an example" });
  const option = (name: string) => HtmlLocator.role("option", { name: new RegExp(`^${name}`) });

  test("the example button opens the picker over the five Start here examples, the open one current", () =>
    run(
      Effect.gen(function* () {
        const scene = yield* open(BARE, "ready");
        scene.expect(picker).toBeAbsent();
        scene
          .click(exampleButton)
          // Opening the picker starts the list of synced presets: it has not answered.
          .loaded("presets", { groups: [], presets: [] })
          .expect(exampleButton)
          .toHaveAttribute("aria-expanded", "true")
          .expect(picker)
          .toHaveAttribute("aria-labelledby", "pg-picker-h")
          .expect(HtmlLocator.role("heading", { name: "Pick an example" }))
          .toHaveAttribute("id", "pg-picker-h")
          .expect(HtmlLocator.role("combobox", { name: "Search examples" }))
          .toHaveAttribute("id", "pg-picker-search")
          .expect(HtmlLocator.role("option"))
          .toHaveCount(START_EXAMPLES.length)
          .expect(HtmlLocator.role("group", { name: "Start here" }))
          .toExist()
          .expect(Locator.className("ui-palette-status"))
          .toHaveText(`${START_EXAMPLES.length} examples`)
          .expect(option(oversell.title))
          .toHaveAttribute("aria-current", "true");
        for (const example of START_EXAMPLES) {
          scene.expect(option(example.title)).toHaveText(`${example.title}${example.description}`);
        }
        expectNamedIdsExist(scene);
      }),
    ));

  test("the synced presets join the list under their own group, and the search narrows it", () =>
    run(
      Effect.gen(function* () {
        const scene = yield* open(BARE, "ready");
        const flags = { deadlock: true, symbolic: false, symmetry: false };
        scene
          .click(exampleButton)
          .loaded("presets", {
            groups: [{ id: "classics", label: "Classics" }],
            presets: [{ id: "peterson", group: "classics", name: "Peterson lock", note: "Two processes, one critical section.", flags }],
          })
          .expect(HtmlLocator.role("option"))
          .toHaveCount(START_EXAMPLES.length + 1)
          .expect(HtmlLocator.role("group", { name: "Classics" }))
          .toExist()
          .expect(option("Peterson lock"))
          .toExist()
          .childEmit(Combobox, "pg-picker-combobox", ComboboxEvents.RequestedInputValue({ inputValue: "peterson", reason: "input-change" }))
          .expect(HtmlLocator.role("option"))
          .toHaveCount(1)
          .expect(Locator.className("ui-palette-status"))
          .toHaveText("1 example")
          .childEmit(Combobox, "pg-picker-combobox", ComboboxEvents.RequestedInputValue({ inputValue: "no such example", reason: "input-change" }))
          .expect(HtmlLocator.role("option"))
          .toHaveCount(0)
          .expect(Locator.text("No example matches that search."))
          .toExist();
      }),
    ));
});

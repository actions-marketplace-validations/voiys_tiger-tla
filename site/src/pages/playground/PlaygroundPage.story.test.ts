/**
 * PlaygroundPage's `update` as Stories: `init`/`update` run, Commands stay pending as data and each test
 * feeds their results back as Messages (nothing runs, so no Layers). Models come from `init` plus Messages,
 * never from a literal. Routes need no query data: the bare `/playground` (the default Start here example)
 * and `/playground?preset=lease` (another Start here example). Run: `bun test src/pages/playground`.
 */
import { describe, expect, test } from "bun:test";
import { Schema } from "effect";
import { Component } from "effect/ui";
import { Story } from "effect/ui/testing";

import { SPECS } from "../../figures/specs.gen.ts";
import { AppRoute } from "../../routes.ts";
import { ClearResult, CopyShareLink, CreateShare, PeekChecker, ReadLink, RunCheck, WatchChecker } from "./commands.ts";
import { DEFAULT_START_ID } from "./model.ts";
import { Summary } from "./model.ts";
import { PlaygroundMessage as Msg } from "./messages.ts";
import { PlaygroundPageNoDeps } from "./PlaygroundPage.ts";
import { encodeHashSpec } from "./source.ts";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const BARE = AppRoute.Playground({ search: {} });
const LEASE = AppRoute.Playground({ search: { preset: "lease" } });
/** Command names as `pending` reports them (a definition's own `.name` is its class name). */
const N = {
  PeekChecker: "playground/PeekChecker",
  WatchChecker: "playground/WatchChecker",
  ReadLink: "playground/ReadLink",
  RunCheck: "playground/RunCheck",
  GoStep: "playground/GoStep",
  SetPlaying: "playground/SetPlaying",
  GotoLine: "playground/GotoLine",
  ClearResult: "playground/ClearResult",
  MarkFix: "playground/MarkFix",
  CreateShare: "playground/CreateShare",
  CopyShareLink: "playground/CopyShareLink",
  Announce: "tiger/status/Announce",
  RouterPush: "effect/ui/Router/Push",
  Focus: "HtmlCommand.focus",
} as const;

const begin = (route: AppRoute = BARE) => Story.start(PlaygroundPageNoDeps, { route, origin: "https://tiger-tla.test" }).keepPending("presets");
/** The page always asks for every example (it serves them as links); a test loads them only when it needs them. */
type Cursor = ReturnType<typeof begin>;

/** What the Story holds pending, by Command name (oldest first). */
const names = (s: Cursor): ReadonlyArray<string> => s.pending.map((entry) => entry.command.name);
const argsOf = (s: Cursor, name: string): unknown => s.pending.find((entry) => entry.command.name === name)?.command.args;

/** Answers every silent Command (`Command.asNoop`, a `Noop` service) in flight, naming the ones it expects. */
const silence = (s: Cursor, expected: ReadonlyArray<string>): Cursor => {
  expect(names(s)).toEqual([...expected]);
  for (const entry of [...s.pending]) s.resolve(entry.command as never, Component.noop as never);
  return s;
};

/** Answers the one silent Command named `name` (the others stay pending). */
const silenceOne = (s: Cursor, name: string): Cursor => {
  const entry = s.pending.find((item) => item.command.name === name);
  if (entry === undefined) throw new Error(`no ${name} pending: ${names(s).join(", ")}`);
  return s.resolve(entry.command as never, Component.noop as never);
};

/** The init Commands, answered: a cold checker, and no hash link on the bare route. */
const answerInit = (s: Cursor, warm = false): Cursor => {
  s.resolve(PeekChecker, Msg.PeekedChecker({ warm }));
  if (names(s).includes(N.ReadLink)) s.resolve(ReadLink, Msg.ReadLink({ link: { _tag: "None" } }));
  return s;
};

/** Checker in, editor in, nothing else pending. */
const ready = (route: AppRoute = BARE): Cursor => {
  const s = answerInit(begin(route));
  s.resolve(WatchChecker, Msg.LoadedChecker()).send(Msg.ReadiedEditor());
  expect(s.pending).toEqual([]);
  return s;
};

const decodeSummary = Schema.decodeUnknownSync(Summary);

/** A Summary built through the Schema: a trace of `rows` states (a run that breaks `NoOversell`), or a pass. */
const traceOf = (rows: number) => ({
  vars: ["stock"],
  rows: Array.from({ length: rows }, (_, index) => ({ action: index === 0 ? null : `Checkout${index}`, values: { stock: String(rows - index) } })),
  loopTo: null,
});
const violated = (rows = 4) =>
  decodeSummary({
    status: "invariant",
    exitCode: 12,
    distinct: 9,
    generated: 14,
    depth: rows,
    elapsedMs: 3.2,
    violatedName: "NoOversell",
    message: null,
    errorFile: null,
    errorLine: null,
    errorCol: null,
    traceSteps: rows,
    traceKind: "invariant",
    stateCount: 9,
    symbolicActive: false,
    symbolicProved: false,
    symbolicK: null,
    symmetryActive: false,
    symmetryFallback: null,
    pluscal: false,
    trace: traceOf(rows),
  });
const passed = () => decodeSummary({ ...violated(), status: "ok", exitCode: 0, violatedName: null, traceSteps: 0, traceKind: null, trace: null });
const parseError = () =>
  decodeSummary({ ...violated(), status: "parse_error", exitCode: 1, violatedName: null, message: "unexpected token", errorFile: "tla", errorLine: 4, errorCol: 2, traceSteps: 0, trace: null });

/** Check, and answer the first `RunCheck` with `summary`; leaves only what the result itself asked for pending. */
const checked = (s: Cursor, summary: Summary = violated()): Cursor => {
  s.send(Msg.ClickedCheck());
  const seq = s.model.checkSeq;
  return s.resolve(RunCheck, Msg.CompletedCheck({ seq, summary, figure: null }));
};

/** A finished result with its polite announcement answered. */
const withResult = (route: AppRoute = BARE, summary: Summary = violated()): Cursor => silence(checked(ready(route), summary), [N.Announce]);

describe("PlaygroundPage: init", () => {
  test("the bare /playground peeks at the checker, watches it and reads the hash link; the default example waits unchecked", () => {
    const s = begin();
    s.expectExact(PeekChecker, WatchChecker, ReadLink);
    expect(s.pending.map((entry) => entry.command.args)).toEqual([{}, {}, {}]);
    expect(s.model.source).toEqual({ _tag: "Start", id: DEFAULT_START_ID });
    expect(s.model).toMatchObject({
      editor: "loading",
      checker: "loading",
      checkPhase: "idle",
      checkSeq: 0,
      result: null,
      figure: null,
      stale: false,
      pendingCheck: false,
      autoCheck: false,
      variant: "buggy",
      pickerOpen: false,
      optionsOpen: false,
    });
    expect(s.model.share.phase).toBe("closed");
  });

  test("/playground?preset=lease starts on that example and never reads the hash", () => {
    const s = begin(LEASE);
    s.expectExact(PeekChecker, WatchChecker);
    expect(s.model.source).toEqual({ _tag: "Start", id: "lease" });
    expect(s.model).toMatchObject({ checkPhase: "idle", result: null, variant: "buggy" });
  });

  test("the answers to the init Commands land in the Model", () => {
    const s = begin();
    s.resolve(PeekChecker, Msg.PeekedChecker({ warm: false }));
    expect(s.model).toMatchObject({ checkerWarm: false, autoCheck: false });
    s.resolve(ReadLink, Msg.ReadLink({ link: { _tag: "None" } }));
    expect(s.model.source).toEqual({ _tag: "Start", id: DEFAULT_START_ID });
    s.resolve(WatchChecker, Msg.LoadedChecker());
    expect(s.model.checker).toBe("ready");
    s.expectNone();
  });

  test("a #preset= link on the bare route loads that example", () => {
    const s = begin();
    s.resolve(PeekChecker, Msg.PeekedChecker({ warm: false })).resolve(ReadLink, Msg.ReadLink({ link: { _tag: "Preset", id: "lease" } }));
    expect(s.model.source).toEqual({ _tag: "Start", id: "lease" });
  });

  test("a hash link that cannot be read falls back to the default example with a note", () => {
    const s = begin();
    s.resolve(PeekChecker, Msg.PeekedChecker({ warm: false })).resolve(ReadLink, Msg.ReadLink({ link: { _tag: "BadSpec", reason: "it was cut off" } }));
    expect(s.model.source).toEqual({ _tag: "Start", id: DEFAULT_START_ID });
    expect(s.model.notes).toHaveLength(1);
    expect(s.model.notes[0]).toContain("it was cut off");
  });
});

describe("PlaygroundPage: readiness", () => {
  test("LoadedChecker and ReadiedEditor each set their phase, in either order, and ask for nothing", () => {
    const s = answerInit(begin());
    s.keepPending(WatchChecker).send(Msg.ReadiedEditor());
    expect(s.model).toMatchObject({ editor: "ready", checker: "loading" });
    s.resolve(WatchChecker, Msg.LoadedChecker());
    expect(s.model).toMatchObject({ editor: "ready", checker: "ready", checkPhase: "idle" });
    s.expectNone();
  });

  test("a failed checker and a failed editor are kept with their reason and announced", () => {
    const checker = answerInit(begin());
    checker.resolve(WatchChecker, Msg.FailedChecker({ message: "the wasm is gone" }));
    expect(checker.model).toMatchObject({ checker: "failed", checkerError: "the wasm is gone" });
    silence(checker, [N.Announce]);

    const editor = ready();
    editor.send(Msg.FailedEditor({ message: "no bundle" }));
    expect(editor.model).toMatchObject({ editor: "failed", editorError: "no bundle" });
    silence(editor, [N.Announce]);
  });

  test("ClickedCheck before the editor is ready is queued: no RunCheck until ReadiedEditor, then it runs at seq 1", () => {
    const s = answerInit(begin());
    s.resolve(WatchChecker, Msg.LoadedChecker());
    s.send(Msg.ClickedCheck());
    s.expectNone();
    expect(s.model).toMatchObject({ pendingCheck: true, checkByReader: true, checkPhase: "idle", checkSeq: 0 });
    s.send(Msg.ReadiedEditor());
    expect(names(s)).toEqual([N.RunCheck]);
    expect(s.model).toMatchObject({ pendingCheck: false, checkPhase: "checking", checkSeq: 1, editor: "ready" });
  });

  test("a warm checker checks the arriving example by itself once the editor is in", () => {
    const s = answerInit(begin(), true);
    expect(s.model).toMatchObject({ checkerWarm: true, autoCheck: true });
    s.resolve(WatchChecker, Msg.LoadedChecker());
    s.send(Msg.ReadiedEditor());
    expect(names(s)).toEqual([N.RunCheck]);
    expect(argsOf(s, N.RunCheck)).toMatchObject({ seq: 1, presetId: DEFAULT_START_ID, figure: { id: DEFAULT_START_ID, kind: "buggy" } });
    expect(s.model).toMatchObject({ autoCheck: false, checkPhase: "checking", checkByReader: false });
  });

  test("a failed checker or editor refuses a check instead of queueing it", () => {
    const s = answerInit(begin());
    s.resolve(WatchChecker, Msg.FailedChecker({ message: "no wasm" }));
    silence(s, [N.Announce]);
    s.send(Msg.ClickedCheck());
    s.expectNone();
    expect(s.model).toMatchObject({ pendingCheck: false, checkPhase: "idle", checkSeq: 0 });
  });
});

describe("PlaygroundPage: a check", () => {
  test("ClickedCheck issues RunCheck with the example's own files, flags and the next seq", () => {
    const s = ready();
    s.send(Msg.ClickedCheck());
    s.expectExact(RunCheck);
    expect(argsOf(s, N.RunCheck)).toEqual({
      seq: 1,
      flags: { deadlock: true, symbolic: false, symmetry: false },
      presetId: DEFAULT_START_ID,
      title: "Sold twice",
      tla: SPECS.oversell.buggy.tla,
      cfg: SPECS.oversell.buggy.cfg,
      figure: { id: DEFAULT_START_ID, kind: "buggy" },
    });
    expect(s.model).toMatchObject({ checkPhase: "checking", checkSeq: 1, checkFailure: "", stale: false, playing: false, checkModule: "Oversell", checkedEdited: false, checkedVariant: "buggy" });
  });

  test("the same on ?preset=lease: that example's files and figure", () => {
    const s = ready(LEASE);
    s.send(Msg.ClickedCheck());
    expect(argsOf(s, N.RunCheck)).toMatchObject({ seq: 1, presetId: "lease", title: "Late save", tla: SPECS.lease.buggy.tla, cfg: SPECS.lease.buggy.cfg, figure: { id: "lease", kind: "buggy" } });
  });

  test("Cmd/Ctrl+Enter (PressedCheckKey) and the editor's own run key (PressedRunInEditor) check the same way", () => {
    const key = ready();
    key.send(Msg.PressedCheckKey());
    expect(names(key)).toEqual([N.RunCheck]);
    expect(key.model).toMatchObject({ checkSeq: 1, checkPhase: "checking" });

    const run = ready();
    run.send(Msg.PressedRunInEditor());
    expect(names(run)).toEqual([N.RunCheck]);
    expect(run.model).toMatchObject({ checkSeq: 1, checkPhase: "checking" });
  });

  test("CompletedCheck with the current seq sets the result, jumps to the last step and announces it", () => {
    const s = ready();
    s.send(Msg.ClickedCheck());
    const summary = violated(4);
    s.resolve(RunCheck, Msg.CompletedCheck({ seq: 1, summary, figure: null }));
    expect(s.model).toMatchObject({ checkPhase: "done", result: summary, figure: null, step: 3, playing: false, stale: false, detailsOpen: true });
    expect(argsOf(s, N.Announce)).toEqual({ text: "NoOversell is broken after 3 steps." });
    // A Start here example that broke its own rule is told in its words; no fix marks for the bug.
    silence(s, [N.Announce]);
  });

  test("a result with no trace starts at step 0", () => {
    const s = ready();
    s.send(Msg.ClickedCheck());
    s.resolve(RunCheck, Msg.CompletedCheck({ seq: 1, summary: passed(), figure: null }));
    expect(s.model).toMatchObject({ checkPhase: "done", step: 0 });
    silence(s, [N.Announce]);
  });

  test("Check while a check runs replaces it: the first run is cut (its worker stops), only the newest answers", () => {
    const s = ready();
    s.send(Msg.ClickedCheck());
    // The reader presses Check again while the first check is still running: RunCheck is `switch`.
    s.keepPending(RunCheck).send(Msg.ClickedCheck());
    expect(s.model.checkSeq).toBe(2);
    expect(s.pending.filter((entry) => entry.command.name === N.RunCheck).map((entry) => [entry.status, (entry.command.args as { seq: number }).seq])).toEqual([["running", 2]]);
    s.resolve(RunCheck, Msg.CompletedCheck({ seq: 2, summary: passed(), figure: null }));
    expect(s.model).toMatchObject({ checkPhase: "done", checkSeq: 2 });
    expect(s.model.result?.status).toBe("ok");
    silence(s, [N.Announce]);
  });

  test("a result for an older seq does nothing, whatever delivers it", () => {
    const s = ready();
    s.send(Msg.ClickedCheck());
    s.keepPending(RunCheck).send(Msg.ClickedCheck());
    const before = s.model;
    s.send(Msg.CompletedCheck({ seq: 1, summary: violated(), figure: null }));
    s.send(Msg.FailedCheck({ seq: 1, message: "old failure" }));
    expect(s.model).toEqual(before);
  });

  test("FailedCheck with the current seq clears the result and keeps the message", () => {
    const s = ready();
    s.send(Msg.ClickedCheck());
    s.keepPending(RunCheck).send(Msg.ClickedCheck());
    s.resolve(RunCheck, Msg.FailedCheck({ seq: 2, message: "the checker crashed" }));
    expect(s.model).toMatchObject({ checkPhase: "failed", checkFailure: "the checker crashed", result: null, figure: null, playing: false });
    silence(s, [N.Announce]);
  });

  test("checking again after a failure starts over from a clean failure message", () => {
    const s = ready();
    s.send(Msg.ClickedCheck());
    s.resolve(RunCheck, Msg.FailedCheck({ seq: 1, message: "boom" }));
    silence(s, [N.Announce]);
    s.send(Msg.ClickedCheck());
    expect(s.model).toMatchObject({ checkPhase: "checking", checkSeq: 2, checkFailure: "" });
    expect(names(s)).toEqual([N.RunCheck]);
  });

  test("on a narrow screen the reader's check also brings the result into view; on a wide one only the heading takes focus later", () => {
    const wide = ready();
    wide.send(Msg.ClickedCheck());
    expect(names(wide)).toEqual([N.RunCheck]);

    const narrow = ready();
    narrow.send(Msg.ChangedWidth({ wide: false }));
    expect(narrow.model.wide).toBe(false);
    narrow.send(Msg.ClickedCheck());
    expect(names(narrow)[0]).toBe(N.RunCheck);
    expect(names(narrow)).toHaveLength(3);
  });

  test("a parse error result points at its line: ClickedGotoError opens the file and goes to the line", () => {
    const s = withResult(BARE, parseError());
    s.send(Msg.ClickedGotoError());
    expect(s.model.tab).toBe("tla");
    expect(names(s)).toEqual([N.GotoLine]);
    expect(argsOf(s, N.GotoLine)).toEqual({ file: "tla", line: 4, col: 2 });
    silence(s, [N.GotoLine]);
  });

  test("ClickedGotoError with no error position does nothing", () => {
    const s = withResult();
    const before = s.model;
    s.send(Msg.ClickedGotoError());
    expect(s.model).toEqual(before);
    s.expectNone();
  });
});

describe("PlaygroundPage: after a result", () => {
  test("ChangedSpec marks the result stale and keeps the reader's text for that file only", () => {
    const s = withResult();
    s.send(Msg.ChangedSpec({ file: "tla", text: "---- MODULE Mine ----\n====\n" }));
    expect(s.model).toMatchObject({ stale: true, edited: true, checkPhase: "done" });
    expect(s.model.docs).toEqual({ tla: "---- MODULE Mine ----\n====\n", cfg: SPECS.oversell.buggy.cfg });
    s.expectNone();
  });

  test("ChangedSpec to the text already there changes nothing", () => {
    const s = withResult();
    const before = s.model;
    s.send(Msg.ChangedSpec({ file: "cfg", text: SPECS.oversell.buggy.cfg }));
    expect(s.model).toEqual(before);
  });

  test("an edit before any check is not stale; checking the edit sends the edit and clears the mark", () => {
    const s = ready();
    s.send(Msg.ChangedSpec({ file: "tla", text: "---- MODULE Mine ----\n====\n" }));
    expect(s.model).toMatchObject({ edited: true, stale: false });
    s.send(Msg.ClickedCheck());
    expect(argsOf(s, N.RunCheck)).toMatchObject({ tla: "---- MODULE Mine ----\n====\n", cfg: SPECS.oversell.buggy.cfg, presetId: null });
    expect(s.model).toMatchObject({ checkedEdited: true, stale: false, checkModule: "Mine" });
  });

  test("an edit while a check runs makes its answer stale", () => {
    const s = ready();
    s.send(Msg.ClickedCheck());
    s.keepPending(RunCheck).send(Msg.ChangedSpec({ file: "cfg", text: "INIT Init\nNEXT Next\n" }));
    expect(s.model.stale).toBe(true);
    s.resolve(RunCheck, Msg.CompletedCheck({ seq: 1, summary: violated(), figure: null }));
    expect(s.model).toMatchObject({ checkPhase: "done", stale: true });
    silence(s, [N.Announce]);
  });

  test("ClickedStep asks the graph and figure to move; the Model follows the mount's MovedStep, which announces a reader's step", () => {
    const s = withResult();
    expect(s.model.step).toBe(3);
    s.send(Msg.ClickedStep({ index: 1 }));
    expect(argsOf(s, N.GoStep)).toEqual({ index: 1 });
    expect(s.model.step).toBe(3);
    silence(s, [N.GoStep]);
    s.send(Msg.MovedStep({ index: 1, source: "reader" }));
    expect(s.model.step).toBe(1);
    expect(names(s)).toEqual([N.Announce]);
    silence(s, [N.Announce]);
    // The page's own move after a check is not news.
    s.send(Msg.MovedStep({ index: 2, source: "shell" }));
    expect(s.model.step).toBe(2);
    s.expectNone();
  });

  test("ClickedStep on the shown step or past either end does nothing", () => {
    const s = withResult();
    s.send(Msg.ClickedStep({ index: 3 }));
    s.send(Msg.ClickedStep({ index: 4 }));
    s.send(Msg.ClickedStep({ index: -1 }));
    s.expectNone();
    expect(s.model.step).toBe(3);
  });

  test("PressedStepKey moves one step or to either end, and stops at the ends", () => {
    const s = withResult();
    // At the last step: next and last stay put.
    s.send(Msg.PressedStepKey({ key: "next" })).send(Msg.PressedStepKey({ key: "last" })).expectNone();
    s.send(Msg.PressedStepKey({ key: "prev" }));
    expect(argsOf(s, N.GoStep)).toEqual({ index: 2 });
    silence(s, [N.GoStep]);
    s.send(Msg.MovedStep({ index: 2, source: "shell" }));
    s.send(Msg.PressedStepKey({ key: "first" }));
    expect(argsOf(s, N.GoStep)).toEqual({ index: 0 });
    silence(s, [N.GoStep]);
    s.send(Msg.MovedStep({ index: 0, source: "shell" }));
    // At the first step: prev and first stay put.
    s.send(Msg.PressedStepKey({ key: "prev" })).send(Msg.PressedStepKey({ key: "first" })).expectNone();
    s.send(Msg.PressedStepKey({ key: "next" }));
    expect(argsOf(s, N.GoStep)).toEqual({ index: 1 });
    silence(s, [N.GoStep]);
    s.send(Msg.MovedStep({ index: 0, source: "shell" }));
    s.send(Msg.PressedStepKey({ key: "last" }));
    expect(argsOf(s, N.GoStep)).toEqual({ index: 3 });
    silence(s, [N.GoStep]);
  });

  test("PressedStepKey with no trace does nothing", () => {
    const s = withResult(BARE, passed());
    s.send(Msg.PressedStepKey({ key: "first" })).send(Msg.PressedStepKey({ key: "next" }));
    s.expectNone();
  });

  test("ClickedPlay asks to play, then to pause once the mount says it is playing", () => {
    const s = withResult();
    s.send(Msg.ClickedPlay());
    expect(argsOf(s, N.SetPlaying)).toEqual({ on: true });
    silence(s, [N.SetPlaying]);
    s.send(Msg.ChangedPlayback({ playing: true }));
    expect(s.model.playing).toBe(true);
    s.send(Msg.ClickedPlay());
    expect(argsOf(s, N.SetPlaying)).toEqual({ on: false });
    silence(s, [N.SetPlaying]);
    s.send(Msg.ChangedPlayback({ playing: false }));
    expect(s.model.playing).toBe(false);
  });

  test("ClickedVersion (Try the fix) loads the fixed files, clears the result and checks them with the next seq", () => {
    const s = withResult();
    s.send(Msg.ClickedVersion({ next: "fixed" }));
    expect(names(s)).toEqual([N.ClearResult, N.RunCheck]);
    expect(argsOf(s, N.RunCheck)).toEqual({
      seq: 3,
      flags: { deadlock: true, symbolic: false, symmetry: false },
      presetId: null,
      title: "Sold twice",
      tla: SPECS.oversell.fixed.tla,
      cfg: SPECS.oversell.fixed.cfg,
      figure: { id: "oversell", kind: "fixed" },
    });
    expect(s.model).toMatchObject({ variant: "fixed", checkPhase: "checking", checkSeq: 3, result: null, stale: false, edited: false, docs: null, focusResult: true, checkedVariant: "fixed" });
    s.resolve(ClearResult, Component.noop);
  });

  test("the fixed version passing marks the definitions the fix changed; Back to the bug checks the buggy files again", () => {
    const s = withResult();
    s.send(Msg.ClickedVersion({ next: "fixed" })).resolve(ClearResult, Component.noop);
    s.resolve(RunCheck, Msg.CompletedCheck({ seq: 3, summary: passed(), figure: null }));
    expect(s.model).toMatchObject({ checkPhase: "done", variant: "fixed", focusResult: false });
    expect(names(s)).toContain(N.Announce);
    expect(names(s)).toContain(N.MarkFix);
    expect(argsOf(s, N.MarkFix)).toEqual({ names: ["Checkout", "SoldOut"] });
    // Focus goes to the result's heading, not through a message.
    expect(names(s)).toHaveLength(3);
    for (const entry of [...s.pending]) s.resolve(entry.command as never, Component.noop as never);

    s.send(Msg.ClickedVersion({ next: "buggy" }));
    expect(argsOf(s, N.RunCheck)).toMatchObject({ seq: 5, presetId: DEFAULT_START_ID, tla: SPECS.oversell.buggy.tla, figure: { id: "oversell", kind: "buggy" } });
    expect(s.model.variant).toBe("buggy");
  });

  test("ClickedVersion on ?preset=lease uses that example's fixed files", () => {
    const s = withResult(LEASE, decodeSummary({ ...violated(), violatedName: "NoStaleWrite" }));
    s.send(Msg.ClickedVersion({ next: "fixed" }));
    expect(argsOf(s, N.RunCheck)).toMatchObject({ tla: SPECS.lease.fixed.tla, cfg: SPECS.lease.fixed.cfg, figure: { id: "lease", kind: "fixed" }, title: "Late save" });
  });

  test("ToggledDetails opens and closes the Start here details", () => {
    const s = withResult();
    expect(s.model.detailsOpen).toBe(true);
    s.send(Msg.ToggledDetails({ open: false }));
    expect(s.model.detailsOpen).toBe(false);
    s.send(Msg.ToggledDetails({ open: true }));
    expect(s.model.detailsOpen).toBe(true);
  });

  test("on a narrow screen the details start closed when a check finishes", () => {
    const s = ready();
    s.send(Msg.ChangedWidth({ wide: false }));
    checked(s);
    expect(s.model.detailsOpen).toBe(false);
  });
});

describe("PlaygroundPage: options", () => {
  test("ClickedOptions toggles the options panel", () => {
    const s = ready();
    s.send(Msg.ClickedOptions());
    expect(s.model.optionsOpen).toBe(true);
    s.send(Msg.ClickedOptions());
    expect(s.model.optionsOpen).toBe(false);
  });

  test("ToggledFlag flips one switch from the example's own, and the next check sends it", () => {
    const s = ready();
    s.send(Msg.ToggledFlag({ flag: "symbolic" }));
    expect(s.model.flags).toEqual({ deadlock: true, symbolic: true, symmetry: false });
    s.send(Msg.ToggledFlag({ flag: "deadlock" }));
    expect(s.model.flags).toEqual({ deadlock: false, symbolic: true, symmetry: false });
    s.send(Msg.ToggledFlag({ flag: "symbolic" }));
    expect(s.model.flags).toEqual({ deadlock: false, symbolic: false, symmetry: false });
    s.send(Msg.ClickedCheck());
    expect(argsOf(s, N.RunCheck)).toMatchObject({ flags: { deadlock: false, symbolic: false, symmetry: false } });
  });

  test("ToggledFlag after a result marks it stale", () => {
    const s = withResult();
    expect(s.model.stale).toBe(false);
    s.send(Msg.ToggledFlag({ flag: "symmetry" }));
    expect(s.model).toMatchObject({ stale: true, flags: { deadlock: true, symbolic: false, symmetry: true } });
  });

  test("ToggledFlag before any result leaves nothing stale", () => {
    const s = ready();
    s.send(Msg.ToggledFlag({ flag: "symmetry" }));
    expect(s.model.stale).toBe(false);
  });

  test("ToggledFlag while a check is running marks its answer stale, as an edit does", () => {
    const s = ready();
    s.send(Msg.ClickedCheck());
    expect(names(s)).toContain(N.RunCheck);
    s.keepPending(RunCheck).send(Msg.ToggledFlag({ flag: "symmetry" }));
    expect(s.model.stale).toBe(true);
  });
});

describe("PlaygroundPage: the picker", () => {
  test("RequestedPicker opens only once the editor is ready, and clears its query", () => {
    const early = answerInit(begin());
    early.resolve(WatchChecker, Msg.LoadedChecker());
    early.send(Msg.RequestedPicker({ open: true }));
    expect(early.model.pickerOpen).toBe(false);
    early.send(Msg.ReadiedEditor());

    const s = ready();
    s.send(Msg.RequestedPicker({ open: true }));
    expect(s.model).toMatchObject({ pickerOpen: true, pickerQuery: "" });
    // The list query is always on (the page serves every example as a link); the picker reads it.
    expect(s.queryInfo.find((query) => query.name === "presets")?.args).toEqual({});
    s.send(Msg.UpdatedPickerQuery({ query: "lea" }));
    expect(s.model.pickerQuery).toBe("lea");
    s.send(Msg.RequestedPicker({ open: false }));
    expect(s.model.pickerOpen).toBe(false);
    expect(s.queryInfo.find((query) => query.name === "presets")?.args).toEqual({});
  });

  test("a pick of another example navigates with a Router push and closes the picker", () => {
    const s = ready();
    s.send(Msg.RequestedPicker({ open: true }));
    s.send(Msg.UpdatedPickerQuery({ query: "retry" }));
    s.send(Msg.PickedExample({ id: "retry" }));
    expect(s.model).toMatchObject({ pickerOpen: false, pickerQuery: "" });
    expect(names(s)).toEqual([N.RouterPush]);
    expect(argsOf(s, N.RouterPush)).toEqual({ route: AppRoute.Playground({ search: { preset: "retry" } }) });
    // The editors stay until the route comes back as a props change.
    expect(s.model.source).toEqual({ _tag: "Start", id: DEFAULT_START_ID });
  });

  test("from ?preset=lease, a pick of another example pushes its route", () => {
    const s = ready(LEASE);
    s.send(Msg.RequestedPicker({ open: true }));
    s.send(Msg.PickedExample({ id: "oversell" }));
    expect(argsOf(s, N.RouterPush)).toEqual({ route: AppRoute.Playground({ search: { preset: "oversell" } }) });
    expect(s.model.pickerOpen).toBe(false);
  });

  test("a pick of the example the URL already names reloads it in place, with no navigation", () => {
    const s = withResult(LEASE, decodeSummary({ ...violated(), violatedName: "NoStaleWrite" }));
    s.send(Msg.ChangedSpec({ file: "tla", text: "---- MODULE Mine ----\n====\n" }));
    s.send(Msg.RequestedPicker({ open: true }));
    s.send(Msg.PickedExample({ id: "lease" }));
    expect(names(s)).toEqual([N.ClearResult]);
    expect(s.model).toMatchObject({ pickerOpen: false, source: { _tag: "Start", id: "lease" }, docs: null, edited: false, result: null, checkPhase: "idle", stale: false });
  });

  test("after a pick navigated, the route coming back loads the example and moves no focus (it stays in the page)", () => {
    const s = ready();
    s.send(Msg.RequestedPicker({ open: true }));
    s.send(Msg.PickedExample({ id: "retry" }));
    silence(s, [N.RouterPush]);
    s.props({ route: AppRoute.Playground({ search: { preset: "retry" } }), origin: "https://tiger-tla.test" });
    expect(names(s)).toEqual([N.ClearResult]);
    expect(s.model).toMatchObject({ source: { _tag: "Start", id: "retry" } });
  });

  test("a route change nobody picked moves no focus", () => {
    const s = ready();
    s.props({ route: LEASE, origin: "https://tiger-tla.test" });
    expect(names(s)).toEqual([N.ClearResult]);
  });

  test("the route coming back as a prop change for another example loads it and drops the old result", () => {
    const s = withResult();
    s.props({ route: LEASE, origin: "https://tiger-tla.test" });
    expect(names(s)).toEqual([N.ClearResult]);
    expect(s.model).toMatchObject({ source: { _tag: "Start", id: "lease" }, result: null, checkPhase: "idle", variant: "buggy" });
    silence(s, [N.ClearResult]);
  });
});

describe("PlaygroundPage: share", () => {
  test("ClickedShare before the editor is ready does nothing", () => {
    const s = answerInit(begin());
    s.resolve(WatchChecker, Msg.LoadedChecker());
    s.send(Msg.ClickedShare());
    expect(s.model.share.phase).toBe("closed");
  });

  test("ClickedShare opens the dialog with the example's title, the module name as placeholder and the picker closed", () => {
    const s = ready();
    s.send(Msg.ClickedShare());
    expect(s.model.share).toEqual({ phase: "editing", title: "Sold twice", error: "", url: "", copy: "idle", placeholder: "Oversell", overLimit: null });
    expect(s.model.pickerOpen).toBe(false);
    s.expectNone();

    const lease = ready(LEASE);
    lease.send(Msg.ClickedShare());
    expect(lease.model.share).toMatchObject({ phase: "editing", title: "Late save", placeholder: SPECS.lease.buggy.module });
  });

  test("UpdatedShareTitle keeps what the reader types", () => {
    const s = ready();
    s.send(Msg.ClickedShare()).send(Msg.UpdatedShareTitle({ title: "My race" }));
    expect(s.model.share).toMatchObject({ phase: "editing", title: "My race", overLimit: null });
  });

  test("RequestedShareClose closes the dialog", () => {
    const s = ready();
    s.send(Msg.ClickedShare()).send(Msg.RequestedShareClose());
    expect(s.model.share.phase).toBe("closed");
  });

  test("SubmittedShare issues CreateShare with the cleaned title, the files and the example's id, and the dialog posts", () => {
    const s = ready();
    s.send(Msg.ClickedShare()).send(Msg.UpdatedShareTitle({ title: "  My   race\n" })).send(Msg.SubmittedShare());
    expect(names(s)).toEqual([N.CreateShare]);
    expect(argsOf(s, N.CreateShare)).toEqual({
      title: "My race",
      flags: { deadlock: true, symbolic: false, symmetry: false },
      presetId: DEFAULT_START_ID,
      tla: SPECS.oversell.buggy.tla,
      cfg: SPECS.oversell.buggy.cfg,
    });
    expect(s.model.share).toMatchObject({ phase: "posting", error: "" });
  });

  test("an empty title shares under the module's name; an edited spec is no longer the example's", () => {
    const s = ready();
    s.send(Msg.ChangedSpec({ file: "tla", text: "---- MODULE Mine ----\nVARIABLE x\n====\n" }));
    s.send(Msg.ClickedShare()).send(Msg.UpdatedShareTitle({ title: "   " })).send(Msg.SubmittedShare());
    expect(argsOf(s, N.CreateShare)).toMatchObject({ title: "Mine", presetId: null, tla: "---- MODULE Mine ----\nVARIABLE x\n====\n" });
  });

  test("the closed dialog and a posting dialog cannot submit again; RequestedShareClose is refused while posting", () => {
    const closed = ready();
    closed.send(Msg.SubmittedShare());
    closed.expectNone();

    const posting = ready();
    posting.send(Msg.ClickedShare()).send(Msg.SubmittedShare());
    posting.keepPending(CreateShare).send(Msg.SubmittedShare());
    expect(names(posting)).toEqual([N.CreateShare]);
    posting.send(Msg.RequestedShareClose());
    expect(posting.model.share.phase).toBe("posting");
  });

  test("a spec too big to share fails before asking the server", () => {
    const s = ready();
    s.send(Msg.ChangedSpec({ file: "tla", text: `---- MODULE Big ----\n${"\\* padding\n".repeat(60_000)}====\n` }));
    s.send(Msg.ClickedShare());
    expect(s.model.share.overLimit).not.toBeNull();
    s.send(Msg.SubmittedShare());
    s.expectNone();
    expect(s.model.share).toMatchObject({ phase: "failed", error: s.model.share.overLimit });
  });

  test("CreatedShare shows the link, copies it and navigates to the share's page", () => {
    const s = ready();
    s.send(Msg.ClickedShare()).send(Msg.SubmittedShare());
    s.resolve(CreateShare, Msg.CreatedShare({ id: "Ab3dEf9hJk", url: "https://example.test/p/Ab3dEf9hJk", title: "Sold twice" }));
    expect(s.model.share).toMatchObject({ phase: "done", url: "https://example.test/p/Ab3dEf9hJk", title: "Sold twice", copy: "idle" });
    expect(s.model.lastSharedId).toBe("Ab3dEf9hJk");
    expect(names(s)).toEqual([N.CopyShareLink, N.RouterPush]);
    expect(argsOf(s, N.CopyShareLink)).toEqual({ url: "https://example.test/p/Ab3dEf9hJk" });
    expect(argsOf(s, N.RouterPush)).toEqual({ route: AppRoute.SharedPlayground({ params: { id: "Ab3dEf9hJk" } }) });
    s.resolve(CopyShareLink, Msg.CopiedLink({ ok: true }));
    expect(s.model.share.copy).toBe("copied");
    silenceOne(s, N.RouterPush);
  });

  test("a copy that fails is said, and Copy link tries again", () => {
    const s = ready();
    s.send(Msg.ClickedShare()).send(Msg.SubmittedShare());
    s.resolve(CreateShare, Msg.CreatedShare({ id: "Ab3dEf9hJk", url: "https://example.test/p/Ab3dEf9hJk", title: "Sold twice" }));
    s.resolve(CopyShareLink, Msg.CopiedLink({ ok: false }));
    silenceOne(s, N.RouterPush);
    expect(s.model.share.copy).toBe("failed");
    // The clipboard said no: the link is focused and selected, so the reader copies it themselves.
    expect(s.pending.filter((entry) => entry.status === "running").map((entry) => entry.command.name)).toEqual(["HtmlCommand.focus", "HtmlCommand.select"]);
    silence(s, ["HtmlCommand.focus", "HtmlCommand.select"]);
    s.send(Msg.ClickedCopyLink());
    expect(argsOf(s, N.CopyShareLink)).toEqual({ url: "https://example.test/p/Ab3dEf9hJk" });
  });

  test("ClickedCopyLink with no link yet does nothing", () => {
    const s = ready();
    s.send(Msg.ClickedShare()).send(Msg.ClickedCopyLink());
    s.expectNone();
  });

  test("FailedCreateShare keeps the dialog open with the sentence; typing a new title reopens it for another try", () => {
    const s = ready();
    s.send(Msg.ClickedShare()).send(Msg.SubmittedShare());
    s.resolve(CreateShare, Msg.FailedCreateShare({ message: "The share service is not answering." }));
    expect(s.model.share).toMatchObject({ phase: "failed", error: "The share service is not answering." });
    s.send(Msg.UpdatedShareTitle({ title: "Again" }));
    expect(s.model.share).toMatchObject({ phase: "editing", title: "Again" });
    s.send(Msg.SubmittedShare());
    expect(names(s)).toEqual([N.CreateShare]);
    expect(s.model.share.phase).toBe("posting");
  });

  test("a failed dialog can be submitted again as it is", () => {
    const s = ready();
    s.send(Msg.ClickedShare()).send(Msg.SubmittedShare());
    s.resolve(CreateShare, Msg.FailedCreateShare({ message: "Offline." }));
    s.send(Msg.SubmittedShare());
    expect(names(s)).toEqual([N.CreateShare]);
    expect(s.model.share).toMatchObject({ phase: "posting", error: "" });
  });
});

describe("PlaygroundPage: a spec carried in the link (?spec=)", () => {
  const spec = { tla: "---- MODULE Linked ----\nVARIABLE x\nInit == x = 0\nNext == x' = x\n====\n", cfg: "INIT Init\nNEXT Next\n", flags: { deadlock: false, symbolic: true, symmetry: false } };
  const linked = AppRoute.Playground({ search: { spec: encodeHashSpec(spec) } });

  test("opens the spec it carries, with its switches, and reads no hash", () => {
    const s = begin(linked);
    expect(names(s)).not.toContain(N.ReadLink);
    expect(s.model.source).toEqual({ _tag: "Link", docs: { tla: spec.tla, cfg: spec.cfg }, flags: spec.flags });
    expect(s.model.notes).toEqual([]);
  });

  test("wins over ?preset= when a link has both", () => {
    const s = begin(AppRoute.Playground({ search: { preset: "lease", spec: encodeHashSpec(spec) } }));
    expect(s.model.source._tag).toBe("Link");
  });

  test("one that cannot be read opens the first example and says why", () => {
    const s = begin(AppRoute.Playground({ search: { spec: "not*base64" } }));
    expect(s.model.source).toEqual({ _tag: "Start", id: DEFAULT_START_ID });
    expect(s.model.notes).toHaveLength(1);
    expect(s.model.notes[0]).toContain("could not be read");
  });

  test("arriving as a prop change (a lesson's Open in the playground) loads it; the same link again does nothing", () => {
    const s = withResult();
    s.props({ route: linked, origin: "https://tiger-tla.test" });
    expect(names(s)).toEqual([N.ClearResult]);
    expect(s.model).toMatchObject({ source: { _tag: "Link" }, result: null });
    silence(s, [N.ClearResult]);
    s.props({ route: linked, origin: "https://tiger-tla.test" });
    expect(s.pending).toEqual([]);
  });
});

/**
 * Stopping a check (QA P0: a check that never ends could not be stopped). Modelled in ttla first: one
 * check per page, a newer check / a pick / a route change / Stop / the page going interrupts the run in
 * flight (RunCheck is `switch`; the runtime interrupts it; WasmClient stops its worker), and a result for
 * an older run never lands.
 */
describe("PlaygroundPage: stopping a check", () => {
  const runChecks = (s: Cursor) => s.pending.filter((entry) => entry.command.name === N.RunCheck);

  test("Stop while a check runs interrupts it, says it stopped and puts focus on the result", () => {
    const s = ready();
    s.send(Msg.ClickedCheck());
    expect(runChecks(s)).toHaveLength(1);
    s.keepPending(RunCheck).send(Msg.ClickedStop());
    expect(runChecks(s).filter((entry) => entry.status === "running")).toEqual([]);
    expect(s.model).toMatchObject({ checkPhase: "stopped", result: null, figure: null });
    expect(names(s)).toEqual(expect.arrayContaining([N.ClearResult, N.Announce, N.Focus]));
  });

  test("a result for the stopped run never lands", () => {
    const s = ready();
    s.send(Msg.ClickedCheck());
    s.keepPending(RunCheck).send(Msg.ClickedStop());
    for (const entry of [...s.pending]) if (entry.status === "running" && entry.command.name !== N.RunCheck) s.resolve(entry.command as never, Component.noop as never);
    const before = s.model;
    s.send(Msg.CompletedCheck({ seq: 1, summary: violated(), figure: null }));
    expect(s.model).toEqual(before);
  });

  test("Stop when nothing runs does nothing", () => {
    const s = ready();
    const before = s.model;
    s.send(Msg.ClickedStop());
    expect(s.model).toEqual(before);
    expect(s.pending).toEqual([]);
  });

  test("Check after a stop runs again", () => {
    const s = ready();
    s.send(Msg.ClickedCheck());
    s.keepPending(RunCheck).send(Msg.ClickedStop());
    for (const entry of [...s.pending]) if (entry.status === "running" && entry.command.name !== N.RunCheck) s.resolve(entry.command as never, Component.noop as never);
    s.send(Msg.ClickedCheck());
    expect(s.model.checkPhase).toBe("checking");
    expect(runChecks(s).filter((entry) => entry.status === "running")).toHaveLength(1);
  });

  test("picking another example while a check runs interrupts it", () => {
    const s = ready();
    s.send(Msg.ClickedCheck());
    s.keepPending(RunCheck).send(Msg.RequestedPicker({ open: true }));
    s.props({ route: LEASE, origin: "https://tiger-tla.test" });
    expect(runChecks(s).filter((entry) => entry.status === "running")).toEqual([]);
    expect(s.model).toMatchObject({ checkPhase: "idle", source: { _tag: "Start", id: "lease" } });
  });

  test("a pick of the example already open, while a check runs, interrupts it and reloads", () => {
    const s = ready(LEASE);
    s.send(Msg.ClickedCheck());
    s.keepPending(RunCheck).send(Msg.RequestedPicker({ open: true }));
    s.send(Msg.PickedExample({ id: "lease" }));
    expect(runChecks(s).filter((entry) => entry.status === "running")).toEqual([]);
    expect(s.model.checkPhase).toBe("idle");
  });
});

describe("PlaygroundPage: a share's checker", () => {
  const SHARE = AppRoute.SharedPlayground({ params: { id: "abcdefghij" } });

  test("is not loaded at init (a share that does not exist never loads one)", () => {
    const s = begin(SHARE);
    expect(names(s)).toContain(N.PeekChecker);
    expect(names(s)).not.toContain(N.WatchChecker);
  });

  test("loads once the share's editor is on the page", () => {
    const s = begin(SHARE);
    s.resolve(PeekChecker, Msg.PeekedChecker({ warm: false }));
    s.keepPending("share").send(Msg.MountedEditor());
    expect(names(s)).toEqual([N.WatchChecker]);
  });

  test("a Start here example's checker loads at init, and its editor mounting asks for nothing more", () => {
    const s = answerInit(begin());
    expect(names(s)).toEqual([N.WatchChecker]);
    s.keepPending(WatchChecker).send(Msg.MountedEditor());
    expect(names(s)).toEqual([N.WatchChecker]);
  });
});

describe("PlaygroundPage: what the tester found", () => {
  test("Check on an empty spec says the spec is empty and sends nothing", () => {
    const s = ready();
    s.send(Msg.ChangedSpec({ file: "tla", text: "   \n" }));
    s.send(Msg.ClickedCheck());
    expect(names(s)).not.toContain(N.RunCheck);
    expect(s.model.checkPhase).toBe("empty");
    expect(argsOf(s, N.Announce)).toEqual({ text: "The spec is empty." });
  });

  test("Back to plain /playground shows the first example, as the URL says", () => {
    const s = ready(LEASE);
    s.props({ route: BARE, origin: "https://tiger-tla.test" });
    expect(s.model.source).toEqual({ _tag: "Start", id: DEFAULT_START_ID });
    expect(names(s)).toContain(N.ClearResult);
  });
});

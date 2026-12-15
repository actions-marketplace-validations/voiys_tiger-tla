/**
 * The Model's Schema holds every state the lesson reaches with the REAL checker: each one decodes as
 * itself (nothing stripped, nothing refused) and survives the JSON codec unchanged (what the server's
 * state and Back/forward restore carry).
 */
import { describe, expect, test } from "bun:test";
import { Schema } from "effect";

import { SCRIPT } from "./ch02.ts";
import type { LessonState } from "./engine.ts";
import { EngineModel, LessonMessage, LessonModel, SCHEMA_MATCHES_ENGINE } from "./schema.ts";
import { Driver } from "./testDriver.ts";

const decode = Schema.decodeUnknownSync(EngineModel);
const json = Schema.toCodecJson(LessonModel);
const toJson = Schema.encodeSync(json);
const fromJson = Schema.decodeUnknownSync(json);

const readerWay = (): Driver => {
  const d = new Driver(SCRIPT);
  d.press().settle().press().settle().press().settle();
  d.send({ kind: "draft", text: "TRUE" }).press().settle();
  d.send({ kind: "pick" }).send({ kind: "choose", index: 0 }).settle();
  d.send({ kind: "draft", text: "tickets >" }).press().settle();
  d.send({ kind: "draft", text: "tickets = 1" }).press().settle();
  d.send({ kind: "swap" }).settle().press();
  return d;
};

const showTheFix = (): Driver => {
  const d = new Driver(SCRIPT);
  d.press().settle().send({ kind: "fix" });
  d.deliver();
  d.deliver();
  d.press(); // pause mid-play
  d.press().settle();
  d.send({ kind: "seek", step: 0 });
  return d;
};

const failedCheck = (): Driver => {
  const d = new Driver(SCRIPT);
  d.press();
  const pending = d.checks.shift();
  if (pending === undefined) throw new Error("no check in flight");
  d.send({ kind: "failed", id: pending.id, message: "The checker stopped (out of memory).", retry: true });
  return d;
};

describe("the Model's Schema, with the real checker", () => {
  const states: ReadonlyArray<LessonState> = [readerWay(), showTheFix(), failedCheck()].flatMap((d) => d.states);

  test("the stories reach every beat, a check in flight, a failed check, a picking state and a pause", () => {
    expect(SCHEMA_MATCHES_ENGINE.every((same) => same)).toBe(true);
    expect(new Set(states.map((state) => state.beat)).size).toBe(SCRIPT.beats.length + 1);
    expect(new Set(states.map((state) => state.busy.kind))).toEqual(new Set(["idle", "checking", "failed"]));
    expect(states.some((state) => state.picking)).toBe(true);
    expect(states.some((state) => state.paused)).toBe(true);
    expect(states.some((state) => state.results?.list.some((result) => result.graph !== undefined))).toBe(true);
  });

  test("every state decodes as itself and survives JSON unchanged", () => {
    expect(states.length).toBeGreaterThan(50);
    for (const state of states) {
      expect(decode(state)).toEqual(state);
      const model = { ...state, keyboard: true, blankFocused: false, mounted: true, figureNote: null, resumed: 3 };
      expect(fromJson(JSON.parse(JSON.stringify(toJson(model))))).toEqual(model);
    }
  });

  test("a Model the engine could not have made is refused", () => {
    const state = states[0];
    if (state === undefined) throw new Error("no state");
    expect(() => decode({ ...state, mode: "teacher" })).toThrow();
    expect(() => decode({ ...state, busy: { kind: "checking", id: 1 } })).toThrow();
  });

  test("Messages carry the engine's results through the Schema too", () => {
    const result = readerWay().states.flatMap((state) => state.results?.list ?? [])[0];
    if (result === undefined) throw new Error("no result");
    const message = LessonMessage.SucceededCheck({ id: 3, result });
    expect(Schema.decodeUnknownSync(LessonMessage)(message)).toEqual(message);
  });
});

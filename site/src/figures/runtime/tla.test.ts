import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { asInt, asOneOf, asRecord, parseTla, parseVars, TlaParseError } from "./tla.ts";

const VECTORS = JSON.parse(readFileSync(join(import.meta.dir, "__fixtures__/tla-vectors.json"), "utf8")) as {
  values: ReadonlyArray<{ value: string; from: string }>;
};

describe("parseTla", () => {
  test("scalars", () => {
    expect(parseTla("42")).toBe(42);
    expect(parseTla("-1")).toBe(-1);
    expect(parseTla("TRUE")).toBe(true);
    expect(parseTla("FALSE")).toBe(false);
    expect(parseTla('"$10"')).toBe("$10");
    expect(parseTla('"a \\"q\\" \\\\ b"')).toBe('a "q" \\ b');
    expect(parseTla("n1")).toBe("n1");
  });

  test("collections", () => {
    expect(parseTla("<<>>")).toEqual([]);
    expect(parseTla("<<2, 1>>")).toEqual([2, 1]);
    expect(parseTla("{}")).toEqual([]);
    expect(parseTla('{"k1"}')).toEqual(["k1"]);
    expect(parseTla("{b1, b2, b3}")).toEqual(["b1", "b2", "b3"]);
    expect(parseTla('(n1 :> "idle" @@ n2 :> "idle")')).toEqual({ n1: "idle", n2: "idle" });
    expect(parseTla("(1 :> TRUE @@ 2 :> FALSE)")).toEqual({ 1: true, 2: false });
    expect(parseTla('[type |-> "pay", try |-> 1, key |-> "k1"]')).toEqual({ type: "pay", try: 1, key: "k1" });
  });

  test("nesting and line breaks", () => {
    expect(parseTla('{[a |-> <<1, {2}>>, b |-> (x :> [c |-> TRUE])],\n   [a |-> <<>>, b |-> (y :> [c |-> FALSE])]}')).toEqual([
      { a: [1, [2]], b: { x: { c: true } } },
      { a: [], b: { y: { c: false } } },
    ]);
  });

  test("fails loud on what it does not understand", () => {
    for (const bad of ["", "<<1, 2", "[a |-> 1", "(a :> 1 @@ a :> 2)", "1.5", "x \\in S", '"open', "[]", "{1,}", "1 2"]) {
      expect(() => parseTla(bad)).toThrow(TlaParseError);
    }
  });

  test(`parses every value in the real checker outputs (${VECTORS.values.length} vectors)`, () => {
    expect(VECTORS.values.length).toBeGreaterThan(100);
    for (const { value, from } of VECTORS.values) {
      try {
        parseTla(value);
      } catch (error) {
        throw new Error(`${from}: ${(error as Error).message}`);
      }
    }
  });
});

describe("accessors", () => {
  test("name the variable and the shape on mismatch", () => {
    const vars = parseVars({ stock: "1", seat: '"held"', owners: "(alice :> 1)" });
    expect(asInt(vars.stock, "stock")).toBe(1);
    expect(asOneOf(vars.seat, ["free", "held"] as const, "seat")).toBe("held");
    expect(asRecord(vars.owners, "owners")).toEqual({ alice: 1 });
    expect(() => asInt(vars.seat, "seat")).toThrow(/seat: expected an integer, got string "held"/);
    expect(() => asOneOf(vars.seat, ["free"], "seat")).toThrow(/expected one of free/);
    expect(() => parseVars({ broken: "<<1" })).toThrow(/variable broken:/);
  });
});

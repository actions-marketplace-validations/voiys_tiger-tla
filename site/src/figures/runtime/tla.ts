/**
 * Parser for TLA+ values as the checker prints them in traces and `states_text` (TLC format).
 * DOM-free, dependency-free. Fails loud: anything it does not understand throws `TlaParseError`.
 *
 * Mapping to plain JS (`TlaValue`):
 *   42, -1                      -> number (integers only)
 *   TRUE / FALSE                -> boolean
 *   "text"                      -> string (\" and \\ unescaped)
 *   n1, alice (model values)    -> string, the bare name. Model values and strings both become strings;
 *                                  figures never need to tell them apart, and keys stay readable.
 *   <<a, b>> (sequence/tuple)   -> array; <<>> -> []
 *   {a, b} (set)                -> array, in the order printed (TLC prints sets sorted)
 *   (k1 :> v1 @@ k2 :> v2)      -> object keyed by the key's printed form (`alice`, `1`, `"x"` -> `x`)
 *   [a |-> 1, b |-> 2] (record) -> object keyed by field name
 * Nested arbitrarily. Whitespace, including newlines inside long values, is ignored.
 */

export type TlaValue = number | boolean | string | ReadonlyArray<TlaValue> | { readonly [key: string]: TlaValue };

export class TlaParseError extends Error {
  constructor(message: string, readonly input: string, readonly at: number) {
    super(`${message} at offset ${at} in ${JSON.stringify(input.length > 120 ? `${input.slice(0, 120)}…` : input)}`);
    this.name = "TlaParseError";
  }
}

const IDENT = /[A-Za-z_][A-Za-z0-9_]*/y;
const INT = /-?\d+/y;

export function parseTla(input: string): TlaValue {
  let at = 0;
  const fail = (message: string): never => {
    throw new TlaParseError(message, input, at);
  };
  const space = (): void => {
    while (at < input.length && /\s/.test(input[at]!)) at++;
  };
  const eat = (token: string): boolean => {
    space();
    if (input.startsWith(token, at)) {
      at += token.length;
      return true;
    }
    return false;
  };
  const expect = (token: string): void => {
    if (!eat(token)) fail(`expected ${JSON.stringify(token)}`);
  };
  const match = (pattern: RegExp): string | null => {
    space();
    pattern.lastIndex = at;
    const found = pattern.exec(input);
    if (!found) return null;
    at += found[0].length;
    return found[0];
  };
  const string = (): string => {
    // opening quote already consumed
    let out = "";
    while (at < input.length) {
      const char = input[at++]!;
      if (char === '"') return out;
      if (char === "\\") {
        const next = input[at++];
        if (next === '"' || next === "\\") out += next;
        else if (next === "n") out += "\n";
        else if (next === "t") out += "\t";
        else fail(`unknown string escape \\${next ?? "end of input"}`);
      } else out += char;
    }
    return fail("unterminated string");
  };
  const list = (close: string): TlaValue[] => {
    const items: TlaValue[] = [];
    if (eat(close)) return items;
    do items.push(value());
    while (eat(","));
    expect(close);
    return items;
  };
  const keyOf = (key: TlaValue, raw: string): string => (typeof key === "string" || typeof key === "number" || typeof key === "boolean" ? String(key) : raw.trim());
  const value = (): TlaValue => {
    space();
    if (at >= input.length) return fail("unexpected end of input");
    if (eat("<<")) return list(">>");
    if (eat("{")) return list("}");
    if (eat('"')) return string();
    if (eat("[")) {
      const record: Record<string, TlaValue> = {};
      if (eat("]")) return fail("empty record");
      do {
        const field = match(IDENT) ?? fail("expected a record field name");
        expect("|->");
        if (field in record) fail(`duplicate record field ${field}`);
        record[field] = value();
      } while (eat(","));
      expect("]");
      return record;
    }
    if (eat("(")) {
      const fn: Record<string, TlaValue> = {};
      do {
        const start = at;
        const key = value();
        const raw = input.slice(start, at);
        expect(":>");
        const name = keyOf(key, raw);
        if (name in fn) fail(`duplicate function key ${name}`);
        fn[name] = value();
      } while (eat("@@"));
      expect(")");
      return fn;
    }
    const int = match(INT);
    if (int !== null) {
      const number = Number(int);
      if (!Number.isSafeInteger(number)) fail(`integer out of range: ${int}`);
      return number;
    }
    const ident = match(IDENT);
    if (ident === "TRUE") return true;
    if (ident === "FALSE") return false;
    if (ident !== null) return ident;
    return fail(`unexpected ${JSON.stringify(input[at])}`);
  };
  const result = value();
  space();
  if (at !== input.length) fail("trailing input");
  return result;
}

/** Parse every printed variable. Throws (with the variable name) on the first one that does not parse. */
export function parseVars(vars: Readonly<Record<string, string>>): Readonly<Record<string, TlaValue>> {
  const out: Record<string, TlaValue> = {};
  for (const [name, text] of Object.entries(vars)) {
    try {
      out[name] = parseTla(text);
    } catch (error) {
      throw new Error(`variable ${name}: ${(error as Error).message}`);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Strict accessors for FigureDef.read: each throws on the wrong shape, naming what it expected.
// ---------------------------------------------------------------------------

const shape = (value: TlaValue | undefined): string =>
  value === undefined ? "nothing" : Array.isArray(value) ? "a sequence or set" : typeof value === "object" ? "a function or record" : `${typeof value} ${JSON.stringify(value)}`;

export function asInt(value: TlaValue | undefined, what: string): number {
  if (typeof value !== "number") throw new Error(`${what}: expected an integer, got ${shape(value)}`);
  return value;
}
export function asBool(value: TlaValue | undefined, what: string): boolean {
  if (typeof value !== "boolean") throw new Error(`${what}: expected TRUE or FALSE, got ${shape(value)}`);
  return value;
}
export function asString(value: TlaValue | undefined, what: string): string {
  if (typeof value !== "string") throw new Error(`${what}: expected a string or model value, got ${shape(value)}`);
  return value;
}
export function asArray(value: TlaValue | undefined, what: string): ReadonlyArray<TlaValue> {
  if (!Array.isArray(value)) throw new Error(`${what}: expected a sequence or set, got ${shape(value)}`);
  return value;
}
export function asRecord(value: TlaValue | undefined, what: string): { readonly [key: string]: TlaValue } {
  if (value === undefined || value === null || typeof value !== "object" || Array.isArray(value)) throw new Error(`${what}: expected a function or record, got ${shape(value)}`);
  return value as { readonly [key: string]: TlaValue };
}
/** A string that must be one of `allowed` (statuses, phases). */
export function asOneOf<T extends string>(value: TlaValue | undefined, allowed: ReadonlyArray<T>, what: string): T {
  const text = asString(value, what);
  if (!(allowed as ReadonlyArray<string>).includes(text)) throw new Error(`${what}: expected one of ${allowed.join(", ")}, got ${JSON.stringify(text)}`);
  return text as T;
}

/**
 * Pure (DOM-free, Edge-safe) helpers that chapter data and the Ch 5–8 toys
 * share: spec rows, TLA+ source inspection for `challenge.verify`, checker
 * problem sentences, and the studio-state sync the toys use.
 *
 * They used to live in `toys/ch05to08-kit.ts`, which made chapter data import
 * a toy module. The kit still re-exports every name, so existing imports keep
 * working; chapter modules should import from here (see the report of the
 * Learn rebuild: that is what keeps toy code out of the Worker bundle).
 */
import type { BilingualSpec, ToyMountContext, WasmCheckResult } from "../../../contracts.ts";
import { defineSpec as defineSpecRows, specTla, type SpecHead, type SpecRow as Row, type SpecRowMeta } from "./spec.ts";
import { toyValues } from "./toyKit.ts";

export type RowMeta = SpecRowMeta;
/** One spec row: [role, TLA+, Plain English, meta?]. Line numbers are assigned by position. */
export type SpecRow = Row;
export type SpecHeader = SpecHead;

export const BLANK: SpecRow = ["blank", "", ""];

export const defineSpec = (header: SpecHeader, rows: ReadonlyArray<SpecRow>): BilingualSpec => defineSpecRows(header, rows);

/** Exact TLA+ source of a spec (lines joined by "\n", no trailing newline). */
export const specSource = (spec: BilingualSpec): string => specTla(spec);

/** `TakeFirst(0)` -> `TakeFirst`; null stays null. */
export const baseAction = (tag: string | null | undefined): string | null => {
  if (tag === null || tag === undefined) return null;
  const paren = tag.indexOf("(");
  return paren === -1 ? tag : tag.slice(0, paren);
};

/** True when a toy control tagged `tag` should light up for the studio's `wanted` tag. */
export const actionMatches = (tag: string, wanted: string | null | undefined): boolean => {
  if (wanted === null || wanted === undefined) return false;
  return wanted === tag || wanted === baseAction(tag);
};

/**
 * Removes TLA+ comments: `\* ...` to end of line and nested `(* ... *)` blocks.
 * String literals are skipped so a `"(*"` inside a string stays intact.
 * Newlines inside removed block comments are kept so line structure survives.
 */
export const stripTlaComments = (src: string): string => {
  let out = "";
  let i = 0;
  let depth = 0;
  while (i < src.length) {
    const c = src[i];
    const n = src[i + 1];
    if (depth > 0) {
      if (c === "(" && n === "*") {
        depth += 1;
        i += 2;
      } else if (c === "*" && n === ")") {
        depth -= 1;
        i += 2;
      } else {
        if (c === "\n") out += "\n";
        i += 1;
      }
      continue;
    }
    if (c === '"') {
      const close = src.indexOf('"', i + 1);
      const stop = close === -1 ? src.length : close + 1;
      out += src.slice(i, stop);
      i = stop;
      continue;
    }
    if (c === "(" && n === "*") {
      depth = 1;
      i += 2;
      continue;
    }
    if (c === "\\" && n === "*") {
      const eol = src.indexOf("\n", i);
      i = eol === -1 ? src.length : eol;
      continue;
    }
    out += c;
    i += 1;
  }
  return out;
};

/**
 * Splits a PlusCal module into the algorithm body (the text inside
 * `(* --algorithm ... *)`, with its own comments removed) and the TLA+ outside
 * it (comments removed). `algorithm` is null when there is no algorithm block.
 */
export const splitPlusCal = (src: string): { readonly algorithm: string | null; readonly outside: string } => {
  const open = /\(\*\s*--(?:fair\s+)?algorithm\b/.exec(src);
  if (open === null) return { algorithm: null, outside: stripTlaComments(src) };
  let depth = 1;
  let i = open.index + 2;
  while (i < src.length && depth > 0) {
    if (src[i] === "(" && src[i + 1] === "*") {
      depth += 1;
      i += 2;
    } else if (src[i] === "*" && src[i + 1] === ")") {
      depth -= 1;
      i += 2;
    } else if (src[i] === "\\" && src[i + 1] === "*") {
      const eol = src.indexOf("\n", i);
      i = eol === -1 ? src.length : eol;
    } else {
      i += 1;
    }
  }
  const body = src.slice(open.index + 2, depth === 0 ? i - 2 : src.length);
  return {
    algorithm: stripTlaComments(body),
    outside: stripTlaComments(src.slice(0, open.index) + src.slice(depth === 0 ? i : src.length)),
  };
};

/** Collapses runs of whitespace to one space and trims. */
export const squash = (text: string): string => text.replace(/\s+/g, " ").trim();

const escapeRe = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Body of the top-level definition `name == ...` or `name(args) == ...` in
 * comment-free TLA+ (everything up to the next column-0 definition, `====` or
 * `----`), whitespace-squashed. Null when the definition is missing.
 */
export const definitionBody = (src: string, name: string): string | null => {
  const head = new RegExp(`^${escapeRe(name)}\\s*(?:\\([^)]*\\))?\\s*==`, "m").exec(src);
  if (head === null) return null;
  const rest = src.slice(head.index + head[0].length);
  const stop = /^(?:[A-Za-z_][A-Za-z0-9_]*\s*(?:\([^)]*\))?\s*==|={4,}|-{4,})/m.exec(rest);
  return squash(stop === null ? rest : rest.slice(0, stop.index));
};

/** True when the `.cfg` (comments ignored) holds `INVARIANT name` / `PROPERTY name` (plural keywords too). */
export const cfgHas = (cfg: string, keyword: "INVARIANT" | "PROPERTY", value: string): boolean =>
  new RegExp(`(?:^|\\s)${keyword}(?:S|IES)?\\s+${escapeRe(value)}(?:\\s|$)`).test(stripTlaComments(cfg));

/** One-line verdict for checker failures that are not the bug the chapter is about. */
export const checkerProblem = (result: WasmCheckResult): string | null => {
  const message = (result.message ?? "").trim().replace(/\.+$/, "");
  const detail = message === "" ? "" : `: ${message}`;
  switch (result.status) {
    case "parse_error":
      return `Parse error (exit ${result.exit_code})${detail}. Fix the syntax and check again.`;
    case "config_error":
      return `Config error (exit ${result.exit_code})${detail}.`;
    case "runtime_error":
      return `The checker hit a runtime error (exit ${result.exit_code})${detail}.`;
    default:
      return null;
  }
};

/** The state a toy mirrors: its values and its depth from the start. */
export interface StudioState {
  /** `var -> TLA+ value text` of the graph state the studio shows. */
  readonly values: Readonly<Record<string, string>>;
  /** BFS depth of that state (Init = 1). */
  readonly depth: number;
}

/**
 * Remembers the last (wasmResult, activeStep) pair a toy mirrored. `take`
 * returns the studio's state only when that pair changed and points at a real
 * graph state, so a toy keeps its local simulation while the checker has no
 * result yet (or refused a step) and follows the studio otherwise.
 */
export const createStudioSync = (): { readonly take: (ctx: ToyMountContext) => StudioState | null } => {
  let lastResult: WasmCheckResult | null | undefined;
  let lastStep = Number.NaN;
  return {
    take: (ctx) => {
      if (ctx.wasmResult === lastResult && ctx.activeStep === lastStep) return null;
      lastResult = ctx.wasmResult;
      lastStep = ctx.activeStep;
      if (ctx.wasmResult === null || ctx.wasmResult.states_text?.[ctx.activeStep] === undefined) return null;
      const level = ctx.wasmResult.graph?.level[ctx.activeStep];
      return { values: toyValues(ctx), depth: level !== undefined && level > 0 ? level : 1 };
    },
  };
};

/** Splits `text` on `separator` at bracket depth 0, outside string literals. */
const splitTopLevel = (text: string, separator: string): ReadonlyArray<string> => {
  const parts: Array<string> = [];
  let depth = 0;
  let inString = false;
  let start = 0;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (inString) {
      if (c === '"') inString = false;
      continue;
    }
    if (c === '"') inString = true;
    else if (c === "[" || c === "{" || c === "(" || (c === "<" && text[i + 1] === "<")) depth += 1;
    else if (c === "]" || c === "}" || c === ")" || (c === ">" && text[i + 1] === ">" && depth > 0)) depth -= 1;
    else if (depth === 0 && text.startsWith(separator, i)) {
      parts.push(text.slice(start, i).trim());
      start = i + separator.length;
    }
    if ((c === "<" && text[i + 1] === "<") || (c === ">" && text[i + 1] === ">")) i += 1;
  }
  const last = text.slice(start).trim();
  if (last !== "" || parts.length > 0) parts.push(last);
  return parts;
};

/** `{a, [x |-> 1]}` -> ["a", "[x |-> 1]"] (elements keep their TLA+ spelling). Null when not a set literal. */
export const parseSetValue = (value: string | undefined): ReadonlyArray<string> | null => {
  if (value === undefined) return null;
  const text = value.trim();
  if (!text.startsWith("{") || !text.endsWith("}")) return null;
  return splitTopLevel(text.slice(1, -1), ",");
};

/** `<<"a", "b">>` -> ["a", "b"] (elements keep their TLA+ spelling). Null when not a tuple. */
export const parseTuple = (value: string | undefined): ReadonlyArray<string> | null => {
  if (value === undefined) return null;
  const text = value.trim();
  if (!text.startsWith("<<") || !text.endsWith(">>")) return null;
  return splitTopLevel(text.slice(2, -2), ",");
};

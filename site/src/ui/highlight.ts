/**
 * A small, conservative syntax tokenizer for code blocks. DOM-free.
 *
 *   tokenize(code, "tla")      -> Token[]           (concatenated text === code, always)
 *   highlightLines(code, lang) -> Token[][]          (split on "\n"; multi-line comments survive)
 *   highlight(code, lang)      -> UiNode[]           (span.syn-* runs, plain text unwrapped)
 *
 * Wrong highlighting is worse than none: every language only colours what it
 * can recognise without context (keywords, strings, numbers, comments,
 * operators, a few names). Anything else stays plain. The TLA+ rules follow
 * src/components/BilingualSpec.ts (TLA_TOKEN, TLA_KEYWORDS) and the fence
 * languages follow src/pages/docs/markdown.ts; neither module is imported.
 */
import { el, text, type UiNode } from "./tree.ts";

export type Lang = "tla" | "cfg" | "sh" | "json" | "yaml" | "ts" | "js" | "c" | "zig" | "toml" | "lua" | "text";

export const LANGS: ReadonlyArray<Lang> = ["tla", "cfg", "sh", "json", "yaml", "ts", "js", "c", "zig", "toml", "lua", "text"];

export type TokenKind = "keyword" | "string" | "number" | "comment" | "operator" | "name" | "plain";

export interface Token {
  readonly kind: TokenKind;
  readonly text: string;
}

/** Fence info strings that map onto a Lang (anything else is an error: say "text" on purpose). */
const ALIASES: Readonly<Record<string, Lang>> = {
  tla: "tla", tlaplus: "tla", "tla+": "tla", pluscal: "tla", pcal: "tla",
  cfg: "cfg",
  sh: "sh", bash: "sh", shell: "sh", console: "sh", zsh: "sh", powershell: "sh", ps1: "sh",
  json: "json", jsonc: "json", ndjson: "json",
  yaml: "yaml", yml: "yaml",
  ts: "ts", typescript: "ts", tsx: "ts",
  js: "js", javascript: "js", mjs: "js", jsx: "js",
  c: "c", h: "c", cpp: "c", "c++": "c", cc: "c", hpp: "c",
  zig: "zig",
  toml: "toml",
  lua: "lua",
  text: "text", txt: "text", plain: "text", "": "text", output: "text",
};

/** Resolves a fence info string (case-insensitive). Throws on an unknown language. */
export const langFromFence = (info: string): Lang => {
  const key = info.trim().toLowerCase().split(/\s+/)[0] ?? "";
  const lang = ALIASES[key];
  if (lang === undefined) throw new Error(`[ui/highlight] unknown code language "${info}"; use one of ${LANGS.join(", ")} or "text"`);
  return lang;
};

// ---------------------------------------------------------------------------------------------
// Engine: ordered sticky rules; unmatched characters accumulate as plain text.
// ---------------------------------------------------------------------------------------------

interface Rule {
  readonly re: RegExp;
  /** A fixed kind, or a classifier for the matched text (identifiers). */
  readonly kind: TokenKind | ((match: string, source: string, index: number) => TokenKind);
}

const sticky = (source: string): RegExp => new RegExp(source, "y");

const run = (code: string, rules: ReadonlyArray<Rule>): Array<Token> => {
  const out: Array<Token> = [];
  let plain = "";
  const push = (kind: TokenKind, value: string): void => {
    if (value === "") return;
    const last = out[out.length - 1];
    if (last !== undefined && last.kind === kind) out[out.length - 1] = { kind, text: last.text + value };
    else out.push({ kind, text: value });
  };
  let i = 0;
  while (i < code.length) {
    let matched = false;
    for (const rule of rules) {
      rule.re.lastIndex = i;
      const m = rule.re.exec(code);
      if (m === null || m[0] === "") continue;
      const kind = typeof rule.kind === "function" ? rule.kind(m[0], code, i) : rule.kind;
      if (plain !== "") {
        push("plain", plain);
        plain = "";
      }
      push(kind, m[0]);
      i += m[0].length;
      matched = true;
      break;
    }
    if (!matched) {
      plain += code[i];
      i += 1;
    }
  }
  if (plain !== "") push("plain", plain);
  return out;
};

const words = (list: string): ReadonlySet<string> => new Set(list.split(/\s+/).filter((w) => w !== ""));

const IDENT = "[A-Za-z_][A-Za-z0-9_]*";
/** An identifier rule that never splits a word: keywords from `set`, everything else plain. */
const identRule = (set: ReadonlySet<string>, extra?: (word: string) => TokenKind | null): Rule => ({
  re: sticky(IDENT),
  kind: (word) => (set.has(word) ? "keyword" : (extra?.(word) ?? "plain")),
});

// ---------------------------------------------------------------------------------------------
// TLA+ and PlusCal
// ---------------------------------------------------------------------------------------------

const TLA_KEYWORDS = words(`MODULE EXTENDS VARIABLE VARIABLES CONSTANT CONSTANTS ASSUME ASSUMPTION AXIOM THEOREM LEMMA
  IF THEN ELSE CASE OTHER LET IN UNCHANGED EXCEPT DOMAIN SUBSET UNION CHOOSE ENABLED LOCAL INSTANCE WITH LAMBDA
  RECURSIVE TRUE FALSE BOOLEAN STRING`);
const PLUSCAL_KEYWORDS = words(`algorithm fair process begin end while do await when with either or if then else elsif
  skip goto variables variable define macro procedure call return assert print`);

const tlaRules = (pluscal: boolean): ReadonlyArray<Rule> => [
  { re: sticky(String.raw`\\\*[^\n]*`), kind: "comment" },
  { re: sticky(String.raw`\(\*[\s\S]*?(?:\*\)|$)`), kind: "comment" },
  { re: sticky(String.raw`"(?:[^"\\\n]|\\.)*"`), kind: "string" },
  { re: sticky(String.raw`-{4,}|={4,}`), kind: "operator" },
  // Quantifiers and temporal operators read as keywords.
  { re: sticky(String.raw`\\[EA](?![A-Za-z])|\b[WS]F_[A-Za-z0-9_]+|<>|\[\]|~>`), kind: "keyword" },
  {
    re: sticky(`${IDENT}'?`),
    kind: (word, source, index) => {
      if (word.endsWith("'")) return "name";
      if (TLA_KEYWORDS.has(word) || (pluscal && PLUSCAL_KEYWORDS.has(word))) return "keyword";
      // A definition: the identifier starts the line and is followed by `==` or `(...) ==`.
      const lineStart = index === 0 || source[index - 1] === "\n";
      if (lineStart && /^(?:\([^)\n]*\))?\s*==/.test(source.slice(index + word.length, index + word.length + 80))) return "name";
      return "plain";
    },
  },
  { re: sticky(String.raw`\d+`), kind: "number" },
  { re: sticky(String.raw`\/\\|\\\/|==|\\[a-z]+|\|->|->|=>|<=>|\.\.|<<|>>|>=|<=|\/=|#|~|=|<|>|\+|-|\*|%|:|@@|:>|!|\|`), kind: "operator" },
];

// ---------------------------------------------------------------------------------------------
// Other languages
// ---------------------------------------------------------------------------------------------

const CFG_KEYWORDS = words(`SPECIFICATION INIT NEXT INVARIANT INVARIANTS PROPERTY PROPERTIES CONSTANT CONSTANTS
  SYMMETRY VIEW CHECK_DEADLOCK CONSTRAINT CONSTRAINTS ACTION_CONSTRAINT ACTION_CONSTRAINTS ALIAS POSTCONDITION TRUE FALSE`);

const cfgRules: ReadonlyArray<Rule> = [
  { re: sticky(String.raw`\\\*[^\n]*`), kind: "comment" },
  { re: sticky(String.raw`\(\*[\s\S]*?(?:\*\)|$)`), kind: "comment" },
  { re: sticky(String.raw`"(?:[^"\\\n]|\\.)*"`), kind: "string" },
  identRule(CFG_KEYWORDS),
  { re: sticky(String.raw`\d+`), kind: "number" },
  { re: sticky(String.raw`<-|=`), kind: "operator" },
];

/** Shell: the command word of each simple command is a keyword; strings, comments, operators. */
const shRules: ReadonlyArray<Rule> = [
  { re: sticky(String.raw`(?<=^|[\n \t])#[^\n]*`), kind: "comment" },
  { re: sticky(String.raw`'[^'\n]*'`), kind: "string" },
  { re: sticky(String.raw`"(?:[^"\\\n]|\\.)*"`), kind: "string" },
  { re: sticky(String.raw`&&|\|\||\||;|>>|>|<`), kind: "operator" },
  {
    re: sticky(String.raw`[A-Za-z_./~][A-Za-z0-9_./:@~+-]*`),
    kind: (word, source, index) => {
      // Command position: start of a line, or after | && || ; (ignoring spaces).
      let j = index - 1;
      while (j >= 0 && (source[j] === " " || source[j] === "\t")) j -= 1;
      const before = j < 0 ? "\n" : source[j];
      const isCommandPosition = before === "\n" || before === "|" || before === ";" || before === "&";
      if (!isCommandPosition) return "plain";
      // `VAR=value cmd` and paths that start with "-" are not command words.
      return word.includes("=") ? "plain" : "keyword";
    },
  },
];

const jsonRules: ReadonlyArray<Rule> = [
  // A string followed by `:` is a key.
  { re: sticky(String.raw`"(?:[^"\\\n]|\\.)*"(?=\s*:)`), kind: "name" },
  { re: sticky(String.raw`"(?:[^"\\\n]|\\.)*"`), kind: "string" },
  { re: sticky(String.raw`-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?`), kind: "number" },
  { re: sticky(String.raw`\b(?:true|false|null)\b`), kind: "keyword" },
];

const yamlRules: ReadonlyArray<Rule> = [
  { re: sticky(String.raw`(?<=^|[\n \t])#[^\n]*`), kind: "comment" },
  { re: sticky(String.raw`(?<=(?:^|\n)[ \t]*)- `), kind: "operator" },
  // A key: first thing on the line (after indentation and an optional "- "), then `:` and a space or the line end.
  { re: sticky(String.raw`(?<=(?:^|\n)[ \t]*(?:- )?)[A-Za-z_][A-Za-z0-9_.-]*(?=:(?:[ \t\n]|$))`), kind: "name" },
  { re: sticky(String.raw`'[^'\n]*'`), kind: "string" },
  { re: sticky(String.raw`"(?:[^"\\\n]|\\.)*"`), kind: "string" },
  // Scalars that are a whole value: booleans and numbers after `: ` up to the line end or a comment.
  { re: sticky(String.raw`(?<=: )(?:true|false|null|~)(?=[ \t]*(?:#|$|\n))`), kind: "keyword" },
  { re: sticky(String.raw`(?<=: )-?\d+(?:\.\d+)?(?=[ \t]*(?:#|$|\n))`), kind: "number" },
  { re: sticky(String.raw`(?<=^|\n)(?:---|\.\.\.)(?=$|\n)`), kind: "operator" },
];

const JS_KEYWORDS = words(`const let var function return if else for while do switch case default break continue
  new class extends import export from as async await yield try catch finally throw typeof instanceof in of
  void delete this super null undefined true false interface type enum implements readonly declare keyof`);

/** Template literals: the literal parts are strings, `${...}` interpolations stay plain. */
const templateRule: Rule = {
  re: sticky(String.raw`\x60(?:[^\x60\\$]|\\[\s\S]|\$(?!\{))*\x60`),
  kind: "string",
};

const jsRules: ReadonlyArray<Rule> = [
  { re: sticky(String.raw`\/\/[^\n]*`), kind: "comment" },
  { re: sticky(String.raw`\/\*[\s\S]*?(?:\*\/|$)`), kind: "comment" },
  { re: sticky(String.raw`'(?:[^'\\\n]|\\.)*'`), kind: "string" },
  { re: sticky(String.raw`"(?:[^"\\\n]|\\.)*"`), kind: "string" },
  templateRule,
  identRule(JS_KEYWORDS),
  { re: sticky(String.raw`\b\d+(?:\.\d+)?\b`), kind: "number" },
  { re: sticky(String.raw`=>|===|!==|==|!=|<=|>=|&&|\|\||\?\?|\?\.|[=+\-*/%<>!?:&|^]`), kind: "operator" },
];

const C_KEYWORDS = words(`auto break case char const continue default do double else enum extern float for goto if
  inline int long register restrict return short signed sizeof static struct switch typedef union unsigned void
  volatile while bool true false NULL nullptr class namespace template typename public private protected virtual
  override noexcept constexpr using new delete this uint8_t uint16_t uint32_t uint64_t int8_t int16_t int32_t
  int64_t size_t`);

const cRules: ReadonlyArray<Rule> = [
  { re: sticky(String.raw`\/\/[^\n]*`), kind: "comment" },
  { re: sticky(String.raw`\/\*[\s\S]*?(?:\*\/|$)`), kind: "comment" },
  { re: sticky(String.raw`(?<=^|\n)[ \t]*#[ \t]*[a-z]+`), kind: "keyword" },
  { re: sticky(String.raw`(?<=#include[ \t]*)<[^>\n]*>`), kind: "string" },
  { re: sticky(String.raw`"(?:[^"\\\n]|\\.)*"`), kind: "string" },
  { re: sticky(String.raw`'(?:[^'\\\n]|\\.)'`), kind: "string" },
  identRule(C_KEYWORDS),
  { re: sticky(String.raw`\b(?:0x[0-9a-fA-F]+|\d+(?:\.\d+)?)[uUlLfF]*\b`), kind: "number" },
];

const ZIG_KEYWORDS = words(`const var fn pub return try if else while for switch struct enum union error defer
  errdefer comptime inline test and or orelse catch unreachable undefined null true false export extern packed
  align noalias threadlocal anytype anyerror type void bool noreturn usize isize u8 u16 u32 u64 i8 i16 i32 i64
  f32 f64 break continue suspend resume nosuspend opaque linksection callconv`);

const zigRules: ReadonlyArray<Rule> = [
  { re: sticky(String.raw`\/\/[^\n]*`), kind: "comment" },
  { re: sticky(String.raw`\\\\[^\n]*`), kind: "string" },
  { re: sticky(String.raw`"(?:[^"\\\n]|\\.)*"`), kind: "string" },
  { re: sticky(String.raw`'(?:[^'\\\n]|\\.)'`), kind: "string" },
  { re: sticky(String.raw`@[A-Za-z_][A-Za-z0-9_]*`), kind: "name" },
  identRule(ZIG_KEYWORDS),
  { re: sticky(String.raw`\b(?:0x[0-9a-fA-F_]+|\d[\d_]*(?:\.\d+)?)\b`), kind: "number" },
];

/** TOML: table headers and keys are names; strings, numbers and booleans only as whole values. */
const tomlRules: ReadonlyArray<Rule> = [
  { re: sticky(String.raw`(?<=^|[\n \t])#[^\n]*`), kind: "comment" },
  { re: sticky(String.raw`"""[\s\S]*?"""`), kind: "string" },
  { re: sticky(String.raw`'''[\s\S]*?'''`), kind: "string" },
  // [table] and [[array.of.tables]] headers, first thing on a line.
  { re: sticky(String.raw`(?<=(?:^|\n)[ \t]*)\[\[?[A-Za-z0-9_.\- "']+\]\]?(?=[ \t]*(?:#|$|\n))`), kind: "name" },
  // A key: first thing on the line, bare, dotted or quoted, followed by `=`.
  { re: sticky(String.raw`(?<=(?:^|\n)[ \t]*)(?:[A-Za-z0-9_-]+|"[^"\n]*"|'[^'\n]*')(?:\.(?:[A-Za-z0-9_-]+|"[^"\n]*"|'[^'\n]*'))*(?=[ \t]*=)`), kind: "name" },
  { re: sticky(String.raw`"(?:[^"\\\n]|\\.)*"`), kind: "string" },
  { re: sticky(String.raw`'[^'\n]*'`), kind: "string" },
  { re: sticky(String.raw`(?<=[=,\[][ \t]*)(?:true|false|[+-]?inf|[+-]?nan)(?=[ \t]*(?:[,\]}#\n]|$))`), kind: "keyword" },
  {
    re: sticky(String.raw`(?<=[=,\[][ \t]*)[+-]?(?:0x[0-9A-Fa-f_]+|0o[0-7_]+|0b[01_]+|\d[\d_]*(?:\.\d[\d_]*)?(?:[eE][+-]?\d+)?)(?=[ \t]*(?:[,\]}#\n]|$))`),
    kind: "number",
  },
  { re: sticky(String.raw`=`), kind: "operator" },
];

const LUA_KEYWORDS = words(`and break do else elseif end false for function goto if in local nil not or repeat return
  then true until while`);

/** Lua: long comments and long strings (`--[==[ ... ]==]`, `[[ ... ]]`) are matched whole. */
const luaRules: ReadonlyArray<Rule> = [
  { re: sticky(String.raw`--\[(=*)\[[\s\S]*?\]\1\]`), kind: "comment" },
  { re: sticky(String.raw`--[^\n]*`), kind: "comment" },
  { re: sticky(String.raw`\[(=*)\[[\s\S]*?\]\1\]`), kind: "string" },
  { re: sticky(String.raw`"(?:[^"\\\n]|\\.)*"`), kind: "string" },
  { re: sticky(String.raw`'(?:[^'\\\n]|\\.)*'`), kind: "string" },
  identRule(LUA_KEYWORDS),
  { re: sticky(String.raw`\b(?:0[xX][0-9A-Fa-f]+(?:\.[0-9A-Fa-f]*)?(?:[pP][+-]?\d+)?|\d+(?:\.\d*)?(?:[eE][+-]?\d+)?)\b`), kind: "number" },
  { re: sticky(String.raw`\.\.\.?|==|~=|<=|>=|::|[=+\-*/%^#<>]`), kind: "operator" },
];

const RULES: Readonly<Record<Exclude<Lang, "tla" | "text">, ReadonlyArray<Rule>>> = {
  cfg: cfgRules,
  sh: shRules,
  json: jsonRules,
  yaml: yamlRules,
  ts: jsRules,
  js: jsRules,
  c: cRules,
  zig: zigRules,
  toml: tomlRules,
  lua: luaRules,
};

/** Tokens for `code`. Their concatenated text is exactly `code`. */
export const tokenize = (code: string, lang: Lang): ReadonlyArray<Token> => {
  if (lang === "text") return code === "" ? [] : [{ kind: "plain", text: code }];
  if (lang === "tla") return run(code, tlaRules(/--(?:algorithm|fair algorithm)\b/.test(code)));
  return run(code, RULES[lang]);
};

/** Tokens split into lines (a token spanning "\n" is cut). `lines.length === code.split("\n").length`. */
export const highlightLines = (code: string, lang: Lang): ReadonlyArray<ReadonlyArray<Token>> => {
  const lines: Array<Array<Token>> = [[]];
  for (const token of tokenize(code, lang)) {
    const parts = token.text.split("\n");
    parts.forEach((part, index) => {
      if (index > 0) lines.push([]);
      if (part !== "") (lines[lines.length - 1] as Array<Token>).push({ kind: token.kind, text: part });
    });
  }
  return lines;
};

/** One token as a node: plain text stays a text node, everything else is `span.syn-<kind>`. */
export const tokenNode = (token: Token): UiNode =>
  token.kind === "plain" ? text(token.text) : el("span", { class: `syn-${token.kind}` }, [token.text]);

/** Highlighted inline nodes for `code` (no line wrappers). */
export const highlight = (code: string, lang: Lang): ReadonlyArray<UiNode> => tokenize(code, lang).map(tokenNode);

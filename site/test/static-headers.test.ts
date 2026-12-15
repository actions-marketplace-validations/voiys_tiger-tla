/**
 * Cache policy guard for public/_headers.
 *
 * Every unhashed .js/.css/.wasm under public/ loads together (visualizer.js
 * imports /graph/*.js, worker.js instantiates /tiger-tla.wasm, ...), so they
 * must all revalidate on one policy; otherwise a deploy can leave a visitor
 * with a fresh module next to a day-old sibling. Only hashed /assets/* output
 * may be immutable.
 *
 * Cloudflare semantics this relies on (Workers static assets, "Headers"):
 * https://developers.cloudflare.com/workers/static-assets/headers/
 *   - a request matching several rules inherits ALL their headers, applied in
 *     file order; a header set twice is joined with ", ", which for
 *     Cache-Control yields conflicting directives ("max-age=86400, public,
 *     max-age=0"). So no file may be matched by two Cache-Control rules.
 *   - `*` is a greedy splat that matches any characters including `/`
 *     (only one per pattern), so `/*.js` would also hit `/graph/x.js`. That is
 *     why _headers lists the root files one by one plus `/graph/*`.
 *   - `! Header` detaches what earlier rules added (modelled below).
 *   - without a rule the default is `public, max-age=0, must-revalidate`.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

const PUBLIC_DIR = join(import.meta.dir, "..", "public");
const REVALIDATE = "public, max-age=0, must-revalidate";
const IMMUTABLE = "public, max-age=31536000, immutable";
const CACHE = "cache-control";

interface Rule {
  readonly pattern: string;
  readonly regex: RegExp;
  readonly ops: ReadonlyArray<{ readonly detach: boolean; readonly name: string; readonly value: string }>;
}

const patternToRegex = (pattern: string): RegExp => {
  if ((pattern.match(/\*/g) ?? []).length > 1) throw new Error(`_headers: more than one splat in ${pattern}`);
  const source = pattern
    .split("*")
    .map((part) =>
      part
        .split(/(:[A-Za-z]\w*)/)
        .map((piece, i) => (i % 2 === 1 ? "[^/]+" : piece.replace(/[.+?^${}()|[\]\\]/g, "\\$&")))
        .join(""),
    )
    .join(".*");
  return new RegExp(`^${source}$`);
};

const parseHeaders = (text: string): Rule[] => {
  const rules: { pattern: string; ops: Rule["ops"][number][] }[] = [];
  for (const raw of text.split(/\r?\n/)) {
    if (raw.trim() === "" || raw.trim().startsWith("#")) continue;
    if (!/^\s/.test(raw)) {
      rules.push({ pattern: raw.trim(), ops: [] });
      continue;
    }
    const current = rules[rules.length - 1];
    if (!current) throw new Error(`_headers: header line before any path: ${raw}`);
    const line = raw.trim();
    if (line.startsWith("!")) {
      current.ops.push({ detach: true, name: line.slice(1).trim().toLowerCase(), value: "" });
      continue;
    }
    const colon = line.indexOf(":");
    if (colon < 1) throw new Error(`_headers: not a "Name: value" line: ${raw}`);
    current.ops.push({ detach: false, name: line.slice(0, colon).trim().toLowerCase(), value: line.slice(colon + 1).trim() });
  }
  return rules.map((r) => ({ ...r, regex: patternToRegex(r.pattern) }));
};

/** The header map Cloudflare serves for `urlPath`: rules in file order, repeats joined with ", ". */
const headersFor = (rules: ReadonlyArray<Rule>, urlPath: string): Map<string, string> => {
  const out = new Map<string, string>();
  for (const rule of rules) {
    if (!rule.regex.test(urlPath)) continue;
    for (const op of rule.ops) {
      if (op.detach) out.delete(op.name);
      else out.set(op.name, out.has(op.name) ? `${out.get(op.name)}, ${op.value}` : op.value);
    }
  }
  return out;
};

const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((entry) => {
    const full = join(dir, entry);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });

const rules = parseHeaders(readFileSync(join(PUBLIC_DIR, "_headers"), "utf8"));
const urlOf = (file: string): string => `/${relative(PUBLIC_DIR, file).split(sep).join("/")}`;
const loaded = walk(PUBLIC_DIR)
  .map(urlOf)
  .filter((url) => /\.(js|css|wasm)$/.test(url) && !url.startsWith("/assets/"))
  .sort();

describe("public/_headers cache policy", () => {
  test("the walk sees the files that load together", () => {
    for (const must of ["/bus.js", "/worker.js", "/visualizer.js", "/visualizer.css", "/presets.js", "/editor.bundle.js", "/tiger-tla.wasm"]) {
      expect(loaded).toContain(must);
    }
    expect(loaded.some((url) => url.startsWith("/graph/"))).toBe(true);
  });

  test("every unhashed .js/.css/.wasm revalidates, explicitly", () => {
    const wrong = loaded.filter((url) => headersFor(rules, url).get(CACHE) !== REVALIDATE);
    expect(wrong.map((url) => `${url}: ${headersFor(rules, url).get(CACHE) ?? "(default)"}`)).toEqual([]);
    const implicit = loaded.filter((url) => !rules.some((r) => r.regex.test(url) && r.ops.some((o) => !o.detach && o.name === CACHE)));
    expect(implicit).toEqual([]);
  });

  test("hashed /assets/* is immutable", () => {
    expect(headersFor(rules, "/assets/index-abc123.js").get(CACHE)).toBe(IMMUTABLE);
    const assets = walk(PUBLIC_DIR).map(urlOf).filter((url) => url.startsWith("/assets/"));
    for (const url of assets) expect(headersFor(rules, url).get(CACHE)).toBe(IMMUTABLE);
  });

  test("no file is matched by two rules that both set Cache-Control", () => {
    const clashes = walk(PUBLIC_DIR)
      .map(urlOf)
      .concat("/assets/index-abc123.js")
      .map((url) => ({
        url,
        rules: rules.filter((r) => r.regex.test(url) && r.ops.some((o) => !o.detach && o.name === CACHE)).map((r) => r.pattern),
      }))
      .filter((c) => c.rules.length > 1);
    expect(clashes).toEqual([]);
  });

  test("the wasm keeps its Content-Type", () => {
    expect(headersFor(rules, "/tiger-tla.wasm").get("content-type")).toBe("application/wasm");
  });
});

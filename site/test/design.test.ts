/**
 * site/DESIGN.md (Google's DESIGN.md format, alpha) must stay true of src/tokens.css.
 *
 * What this checks, token family by token family:
 * - colors: every `colors.light.<name>` / `colors.dark.<name>` equals `--<name>` in the light
 *   (`:root, :root[data-theme="light"]`) or dark (`:root[data-theme="dark"]`) block. A CSS value
 *   `var(--x)` must be the reference `{colors.<theme>.x}`; `primary` must be `{colors.<theme>.ink}`.
 *   Every property in a theme block needs its token.
 * - spacing: every `spacing.<name>` equals `--<name>` on `:root`, at every probe width. Groups
 *   `below-N` hold the value that applies under N px (the narrowest group that names a token wins).
 * - typography: each token is checked against the CSS rules that set its role (TYPE_SOURCES below),
 *   at every probe width, for family (the first family of `--sans` / `--mono`), size, line height,
 *   weight, tracking and font features.
 * - rounded: every token is 0, and so is every `border-radius` in tokens.css and figures.css.
 * - motion: each token against its source (MOTION_SOURCES below); no `transition` in tokens.css
 *   outside reduced motion, and in figures.css only on `.fig-hide`.
 * - coverage: every custom property on `:root` in tokens.css is a token above, or a bridge or
 *   figure alias in the commented allow-lists below (which must alias a covered token or be one of
 *   the listed literals).
 *
 * To update either side:
 * - Changed a value in tokens.css: change the same token in DESIGN.md's front matter (and its prose
 *   if the role changed), then `bun test test/design.test.ts && bun run design:check`.
 * - Added a custom property: add a token with the same name to DESIGN.md (a colour in both `light`
 *   and `dark`; a breakpoint value in the `below-N` group), or, if it only exists for the editor or
 *   visualizer bundles, add it to BRIDGE with a comment.
 * - Added a type role or a motion: add the token to DESIGN.md and its source to TYPE_SOURCES or
 *   MOTION_SOURCES here.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const SITE = join(import.meta.dir, "..");
const read = (path: string): string => readFileSync(join(SITE, path), "utf8");

// ============================================================================
// DESIGN.md front matter
// ============================================================================

type Yaml = string | number | boolean | null | YamlMap | ReadonlyArray<Yaml>;
interface YamlMap {
  readonly [key: string]: Yaml;
}

const isMap = (v: Yaml | undefined): v is YamlMap => typeof v === "object" && v !== null && !Array.isArray(v);

const frontMatter = (markdown: string): YamlMap => {
  const lines = markdown.split("\n");
  if (lines[0] !== "---") throw new Error("DESIGN.md must open with a `---` front matter line");
  const end = lines.indexOf("---", 1);
  if (end < 0) throw new Error("DESIGN.md front matter has no closing `---` line");
  const parsed = Bun.YAML.parse(lines.slice(1, end).join("\n")) as Yaml;
  if (!isMap(parsed)) throw new Error("DESIGN.md front matter is not a map");
  return parsed;
};

const DESIGN = frontMatter(read("DESIGN.md"));
const section = (key: string): YamlMap => {
  const value = DESIGN[key];
  if (!isMap(value)) throw new Error(`DESIGN.md front matter has no \`${key}\` map`);
  return value;
};

// ============================================================================
// A small CSS reader: rules with their @media context, comments stripped
// ============================================================================

interface CssRule {
  readonly selector: string;
  readonly media: ReadonlyArray<string>;
  readonly decls: ReadonlyMap<string, string>;
}

const normSelector = (s: string): string => s.replace(/\s+/g, " ").replace(/\s*,\s*/g, ", ").trim();

const parseCss = (source: string): ReadonlyArray<CssRule> => {
  const css = source.replace(/\/\*[\s\S]*?\*\//g, "");
  const rules: CssRule[] = [];
  const stack: Array<{ prelude: string; decls: Map<string, string> }> = [];
  let buffer = "";
  const declare = (): void => {
    const text = buffer.trim();
    buffer = "";
    const top = stack[stack.length - 1];
    if (!text || !top) return;
    const colon = text.indexOf(":");
    if (colon < 0) throw new Error(`unparseable declaration \`${text}\` in \`${top.prelude}\``);
    top.decls.set(text.slice(0, colon).trim(), text.slice(colon + 1).trim());
  };
  for (let i = 0; i < css.length; i++) {
    const ch = css[i] as string;
    if (ch === '"' || ch === "'") {
      const close = css.indexOf(ch, i + 1);
      if (close < 0) throw new Error("unterminated string in CSS");
      buffer += css.slice(i, close + 1);
      i = close;
    } else if (ch === "{") {
      stack.push({ prelude: buffer.trim(), decls: new Map() });
      buffer = "";
    } else if (ch === ";") {
      declare();
    } else if (ch === "}") {
      declare();
      const done = stack.pop();
      if (!done) throw new Error("unbalanced `}` in CSS");
      if (!done.prelude.startsWith("@")) {
        rules.push({ selector: normSelector(done.prelude), media: stack.map((s) => s.prelude).filter((p) => p.startsWith("@")), decls: done.decls });
      }
    } else {
      buffer += ch;
    }
  }
  if (stack.length) throw new Error("unbalanced `{` in CSS");
  return rules;
};

const TOKENS_CSS = read("src/tokens.css");
const FIGURES_CSS = read("src/figures/figures.css");
const TOKENS = parseCss(TOKENS_CSS);
const FIGURES = parseCss(FIGURES_CSS);

/** Does every @media of a rule hold at `width`? Width queries only; any other feature never holds. */
const mediaHolds = (media: ReadonlyArray<string>, width: number): boolean =>
  media.every((m) => {
    const query = m.replace(/^@media\s+/, "");
    const parts = query.split(/\s+and\s+/);
    return parts.every((part) => {
      const w = /^\((max|min)-width:\s*(\d+)px\)$/.exec(part.trim());
      if (!w) return false;
      const n = Number(w[2]);
      return w[1] === "max" ? width <= n : width >= n;
    });
  });

/** The parts an @media query may be built from: a width bound or one of the known features. Anything new fails loud. */
const MEDIA_PART = /^(\((max|min)-width: \d+px\)|\(prefers-color-scheme: dark\)|\(prefers-reduced-motion: ?reduce\)|print|\(scripting: none\)|\(pointer: ?coarse\)|\(forced-colors: active\))$/;

/** The value of `prop` on `selector` at `width`: the last matching declaration in source order. */
const valueAt = (rules: ReadonlyArray<CssRule>, selector: string, prop: string, width: number): string | undefined => {
  let found: string | undefined;
  for (const rule of rules) {
    if (rule.selector !== selector || !rule.decls.has(prop) || !mediaHolds(rule.media, width)) continue;
    found = rule.decls.get(prop);
  }
  return found;
};

const PROBE_WIDTHS = [1440, 1280, 1279, 1100, 1024, 1023, 900, 768, 767, 700, 640, 639, 600, 540, 480, 479, 428, 400, 380, 379, 360, 320];

/** Groups `below-N` inside a token category, as [threshold, group]. Any other sub-map is an error. */
const groupsOf = (category: YamlMap, isLeaf: (v: Yaml) => boolean): ReadonlyArray<readonly [number, YamlMap]> => {
  const out: Array<readonly [number, YamlMap]> = [];
  for (const [key, value] of Object.entries(category)) {
    if (isLeaf(value)) continue;
    const m = /^below-(\d+)$/.exec(key);
    if (!m || !isMap(value)) throw new Error(`unknown group \`${key}\`: groups are named below-<width>`);
    out.push([Number(m[1]), value]);
  }
  return out.sort((a, b) => a[0] - b[0]);
};

/** The token value for `name` at `width`: the narrowest `below-N` group with width < N that names it, else the top level. */
const tokenAt = (category: YamlMap, groups: ReadonlyArray<readonly [number, YamlMap]>, name: string, width: number): Yaml | undefined => {
  for (const [threshold, group] of groups) if (width < threshold && name in group) return group[name];
  return category[name];
};

const leafNames = (category: YamlMap, groups: ReadonlyArray<readonly [number, YamlMap]>): ReadonlySet<string> => {
  const names = new Set<string>();
  for (const [key] of Object.entries(category)) if (!/^below-\d+$/.test(key)) names.add(key);
  for (const [, group] of groups) for (const key of Object.keys(group)) names.add(key);
  return names;
};

const zero = (v: string): string => (/^-?0(\.0+)?(px|em|rem|ch|s|ms)?$/.test(v) ? "0" : v);

// ============================================================================
// Colors
// ============================================================================

const THEME_BLOCKS = { light: ':root, :root[data-theme="light"]', dark: ':root[data-theme="dark"]' } as const;
const themeBlock = (theme: keyof typeof THEME_BLOCKS): ReadonlyMap<string, string> => {
  const rule = TOKENS.find((r) => r.selector === THEME_BLOCKS[theme] && r.media.length === 0);
  if (!rule) throw new Error(`tokens.css has no ${theme} block (${THEME_BLOCKS[theme]})`);
  return new Map([...rule.decls].filter(([k]) => k.startsWith("--")));
};

describe("DESIGN.md colors match tokens.css", () => {
  const colors = section("colors");
  for (const theme of ["light", "dark"] as const) {
    const group = colors[theme];
    const block = themeBlock(theme);
    test(`${theme}: every token equals the custom property it names`, () => {
      if (!isMap(group)) throw new Error(`colors.${theme} is missing`);
      const wrong: string[] = [];
      for (const [name, value] of Object.entries(group)) {
        if (name === "primary") {
          if (value !== `{colors.${theme}.ink}`) wrong.push(`colors.${theme}.primary must be {colors.${theme}.ink} (the ink is the primary), got ${String(value)}`);
          continue;
        }
        const css = block.get(`--${name}`);
        if (css === undefined) {
          wrong.push(`colors.${theme}.${name} names --${name}, which the ${theme} block does not define`);
          continue;
        }
        const alias = /^var\(--([\w-]+)\)$/.exec(css);
        const expected = alias ? `{colors.${theme}.${alias[1]}}` : css.toLowerCase();
        if (String(value).toLowerCase() !== expected) wrong.push(`colors.${theme}.${name} is ${String(value)}, tokens.css --${name} is ${css} (expected ${expected})`);
      }
      expect(wrong).toEqual([]);
    });
    test(`${theme}: every custom property in the block has a token`, () => {
      if (!isMap(group)) throw new Error(`colors.${theme} is missing`);
      const missing = [...block.keys()].filter((prop) => !(prop.slice(2) in group)).map((prop) => `${prop} (${theme}) has no colors.${theme}.${prop.slice(2)}`);
      expect(missing).toEqual([]);
    });
  }
  test("colors has only the light and dark groups", () => {
    expect(Object.keys(colors).sort()).toEqual(["dark", "light"]);
  });
});

// ============================================================================
// Spacing
// ============================================================================

const ROOT_RULES = TOKENS.filter((r) => r.selector === ":root");

describe("DESIGN.md spacing matches tokens.css", () => {
  const spacing = section("spacing");
  const groups = groupsOf(spacing, (v) => !isMap(v));
  const names = leafNames(spacing, groups);
  test("every spacing token names a custom property on :root", () => {
    const missing = [...names].filter((n) => !ROOT_RULES.some((r) => r.decls.has(`--${n}`))).map((n) => `spacing.${n} names --${n}, which :root does not define`);
    expect(missing).toEqual([]);
  });
  test("every spacing token equals its custom property at every probe width", () => {
    const wrong: string[] = [];
    for (const name of names) {
      for (const width of PROBE_WIDTHS) {
        const css = valueAt(TOKENS, ":root", `--${name}`, width);
        const token = tokenAt(spacing, groups, name, width);
        if (css === undefined || token === undefined || zero(String(token)) !== zero(css)) wrong.push(`spacing.${name} at ${width}px: DESIGN.md ${String(token)}, tokens.css ${String(css)}`);
      }
    }
    expect(wrong).toEqual([]);
  });
});

// ============================================================================
// Typography
// ============================================================================

/**
 * Where each type role is set: selectors in priority order. A property comes from the first
 * selector that declares it at the probe width (each list ends where the role inherits from).
 */
const TYPE_SOURCES: Readonly<Record<string, ReadonlyArray<string>>> = {
  display: [".ui-display", "body"],
  "display-mono": [".site-not-found .ui-display", ".ui-display", "body"],
  h1: ["h1, .ui-h1", "body"],
  h2: ["h2, .ui-h2", "body"],
  h3: ["h3, .ui-h3", "body"],
  h4: ["h4", "body"],
  lead: [".ui-lead", "body"],
  body: ["body"],
  "body-strong": [".ui-points-lead", "body"],
  prose: [".ui-prose", "body"],
  small: [".ui-small", "body"],
  "small-strong": [".ui-field-label", "body"],
  "nav-large": [".site-drawer-link", "body"],
  label: [".ui-label", "body"],
  code: [".ui-code-pre", "code, kbd, samp, pre", "body"],
  "code-inline": [":not(pre) > code, .ui-inline-code", "code, kbd, samp, pre"],
  "mono-small": [".ui-code-title", "body"],
  wordmark: [".ui-wordmark", "body"],
};

const TYPE_PROPS = [
  ["fontFamily", "font-family"],
  ["fontSize", "font-size"],
  ["lineHeight", "line-height"],
  ["fontWeight", "font-weight"],
  ["letterSpacing", "letter-spacing"],
  ["fontFeature", "font-feature-settings"],
] as const;

const rootVar = (name: string): string => {
  const value = valueAt(TOKENS, ":root", name, 1440);
  if (value === undefined) throw new Error(`:root does not define ${name}`);
  return value;
};
const firstFamily = (stack: string): string => (stack.split(",")[0] ?? "").trim().replace(/^["']|["']$/g, "");
const FAMILIES: Readonly<Record<string, string>> = { "var(--sans)": firstFamily(rootVar("--sans")), "var(--mono)": firstFamily(rootVar("--mono")) };

const cssType = (sources: ReadonlyArray<string>, prop: string, width: number): string | undefined => {
  for (const selector of sources) {
    const value = valueAt(TOKENS, selector, prop, width);
    if (value !== undefined) return value;
  }
  return undefined;
};

const normType = (key: string, value: string | undefined): string | undefined => {
  if (key === "fontWeight") return value ?? "400";
  if (key === "letterSpacing") return zero(value ?? "0");
  if (key === "fontFamily") return value === undefined ? undefined : (FAMILIES[value] ?? `unmapped family ${value}`);
  if (key === "fontFeature") return value?.replace(/'/g, '"').replace(/\s+/g, " ");
  return value;
};

describe("DESIGN.md typography matches tokens.css", () => {
  const typography = section("typography");
  const groups = groupsOf(typography, (v) => isMap(v) && "fontFamily" in v);
  const names = leafNames(typography, groups);
  test("every type token has a source and every source a token", () => {
    expect([...names].sort()).toEqual(Object.keys(TYPE_SOURCES).sort());
  });
  test("every type token equals its CSS role at every probe width", () => {
    const wrong: string[] = [];
    for (const name of names) {
      const sources = TYPE_SOURCES[name];
      if (!sources) continue;
      for (const width of PROBE_WIDTHS) {
        const token = tokenAt(typography, groups, name, width);
        if (!isMap(token)) {
          wrong.push(`typography.${name} at ${width}px: no token`);
          continue;
        }
        for (const [key, prop] of TYPE_PROPS) {
          const raw = token[key];
          // The token names the family; the CSS names a custom property whose first family it is.
          const fromToken = raw === undefined ? undefined : key === "fontFamily" ? String(raw) : normType(key, String(raw));
          const fromCss = normType(key, cssType(sources, prop, width));
          if (fromToken !== fromCss) wrong.push(`typography.${name}.${key} at ${width}px: DESIGN.md ${String(fromToken)}, tokens.css ${String(fromCss)} (${sources[0]})`);
        }
      }
    }
    expect(wrong).toEqual([]);
  });
  test("every @media query in tokens.css is one this test understands", () => {
    const unknown = [...new Set(TOKENS.flatMap((r) => r.media))].filter((m) => !m.replace(/^@media\s+/, "").split(/\s+and\s+/).every((part) => MEDIA_PART.test(part.trim())));
    expect(unknown).toEqual([]);
  });
});

// ============================================================================
// Rounded
// ============================================================================

describe("DESIGN.md rounded: everything is square", () => {
  test("every rounded token is 0", () => {
    const rounded = section("rounded");
    expect(Object.entries(rounded).filter(([, v]) => zero(String(v)) !== "0")).toEqual([]);
  });
  test("every border-radius in tokens.css and figures.css is 0, and so are the bridge radii", () => {
    const radii = [...TOKENS, ...FIGURES].flatMap((r) => [...r.decls].filter(([k]) => k === "border-radius").map(([, v]) => ({ selector: r.selector, value: v })));
    expect(radii.length).toBeGreaterThan(0);
    expect(radii.filter((r) => zero(r.value.replace(/\s*!important$/, "")) !== "0")).toEqual([]);
    expect([rootVar("--radius-s"), rootVar("--radius-m")].map(zero)).toEqual(["0", "0"]);
  });
});

// ============================================================================
// Motion
// ============================================================================

const ms = (v: string): number => {
  const m = /^(-?[\d.]+)(ms|s)$/.exec(v.trim());
  if (!m) throw new Error(`not a duration: ${v}`);
  return m[2] === "s" ? Math.round(Number(m[1]) * 1000) : Number(m[1]);
};

const STEPPER = read("src/figures/runtime/stepper.ts");
const stepperDefault = (option: string): number => {
  const m = new RegExp(`options\\.${option} \\?\\? (\\d+)`).exec(STEPPER);
  if (!m) throw new Error(`stepper.ts has no \`options.${option} ?? <ms>\` default`);
  return Number(m[1]);
};
const figHide = (): { duration: number; ease: string } => {
  const rule = FIGURES.find((r) => r.selector === ".fig-hide");
  const transition = rule?.decls.get("transition");
  const m = transition ? /^opacity ([\d.]+m?s) var\(--anatomy-ease\)$/.exec(transition) : null;
  if (!m?.[1]) throw new Error(`figures.css .fig-hide transition changed: ${String(transition)}`);
  const ease = FIGURES.find((r) => r.selector === ".iso")?.decls.get("--anatomy-ease");
  if (!ease) throw new Error("figures.css .iso has no --anatomy-ease");
  return { duration: ms(m[1]), ease };
};

/** Each motion token's source: [duration, delay, timing function] as the code has them. */
const MOTION_SOURCES: Readonly<Record<string, () => { duration: number; delay: number; timingFunction?: string }>> = {
  // Hovers are instant; --dur-fast is also what the visualizer bridge reads.
  "state-change": () => ({ duration: ms(rootVar("--dur-fast")), delay: 0 }),
  // Route changes swap inside a View Transition with no animation.
  "page-change": () => {
    const rule = TOKENS.find((r) => r.selector === "::view-transition-old(root), ::view-transition-new(root)");
    if (rule?.decls.get("animation") !== "none") throw new Error("tokens.css no longer turns off the root view transition");
    return { duration: 0, delay: 0 };
  },
  // The stepper tweens in script with cubic in-out; the token gives its CSS equivalent.
  "figure-step": () => {
    if (!STEPPER.includes("4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2")) throw new Error("stepper.ts no longer eases with cubic in-out");
    return { duration: stepperDefault("tweenMs"), delay: 0 };
  },
  "figure-play": () => ({ duration: stepperDefault("tweenMs"), delay: stepperDefault("playMs") }),
  "figure-reveal": () => {
    const { duration, ease } = figHide();
    return { duration, delay: 0, timingFunction: ease };
  },
};

describe("DESIGN.md motion matches the code", () => {
  const motion = section("motion");
  test("every motion token has a source and every source a token", () => {
    expect(Object.keys(motion).sort()).toEqual(Object.keys(MOTION_SOURCES).sort());
  });
  for (const [name, source] of Object.entries(MOTION_SOURCES)) {
    test(`motion.${name}`, () => {
      const token = motion[name];
      if (!isMap(token)) throw new Error(`motion.${name} is missing`);
      const want = source();
      expect({ duration: ms(String(token.duration)), delay: ms(String(token.delay)) }).toEqual({ duration: want.duration, delay: want.delay });
      if (want.timingFunction !== undefined) expect(String(token.timingFunction).replace(/\s+/g, "")).toBe(want.timingFunction.replace(/\s+/g, ""));
    });
  }
  test("tokens.css has no transition or animation outside reduced motion and the view-transition reset", () => {
    const moving = TOKENS.filter((r) => !r.media.some((m) => m.includes("prefers-reduced-motion")))
      .flatMap((r) => [...r.decls].filter(([k, v]) => /^(transition|animation)(-|$)/.test(k) && v !== "none").map(([k, v]) => `${r.selector} { ${k}: ${v} }`));
    expect(moving).toEqual([]);
  });
  test("figures.css transitions only .fig-hide", () => {
    const transitions = FIGURES.filter((r) => !r.media.some((m) => m.includes("prefers-reduced-motion"))).filter((r) => [...r.decls].some(([k, v]) => k.startsWith("transition") && v !== "none")).map((r) => r.selector);
    expect(transitions).toEqual([".fig-hide"]);
  });
});

// ============================================================================
// Coverage: every custom property on :root is a token or an allowed alias
// ============================================================================

/**
 * Bridge tokens: names that /editor.bundle.js (CodeMirror) and /visualizer.css read. They exist
 * only for those third-party bundles, so DESIGN.md does not name them; each must alias a covered
 * token, or be one of the literals below.
 */
const BRIDGE: Readonly<Record<string, string | null>> = {
  "--bg": null, "--text": null, "--line": null, "--line-strong": null, "--surface": null, "--surface-2": null,
  "--accent": null, "--accent-soft": null, "--font-mono": null, "--font-sans": null,
  "--space-1": null, "--space-2": null, "--space-3": null, "--space-4": null, "--space-5": null,
  "--active-line": null, "--selection-bg": null, "--ok": null, "--err": null, "--warn": null,
  "--graph-node": null, "--graph-node-stroke": null, "--graph-edge": null, "--graph-label": null,
  "--graph-path": null, "--graph-selected": null,
  // Literal bridges: square corners, the visualizer's own ease (its animations are switched off on
  // the playground), and the visualizer's dimming opacity.
  "--radius-s": "0", "--radius-m": "0", "--ease-out": "cubic-bezier(0.22, 1, 0.36, 1)", "--graph-dim": "0.34",
};

/** Figure aliases: src/figures/figures.css reads these; each maps a site token onto the plate. */
const FIGURE_ALIASES = ["--fig-paper", "--fig-ink", "--fig-rule", "--fig-muted", "--fig-violation", "--fig-pass", "--fig-focus", "--fig-mono"];

describe("every :root custom property in tokens.css is covered", () => {
  const colors = section("colors");
  const light = colors.light;
  const spacing = section("spacing");
  const spacingNames = leafNames(spacing, groupsOf(spacing, (v) => !isMap(v)));
  const covered = new Set<string>([
    ...(isMap(light) ? Object.keys(light).filter((k) => k !== "primary").map((k) => `--${k}`) : []),
    ...[...spacingNames].map((k) => `--${k}`),
    "--sans", "--mono", // typography fontFamily, checked above
    "--dur-fast", // motion.state-change, checked above
  ]);
  const rootProps = new Set(TOKENS.filter((r) => r.selector.startsWith(":root") && !r.selector.includes(" ") && !r.media.includes("@media print")).flatMap((r) => [...r.decls.keys()].filter((k) => k.startsWith("--"))));

  test("no custom property is left without a token or an allow-list entry", () => {
    const loose = [...rootProps].filter((p) => !covered.has(p) && !(p in BRIDGE) && !FIGURE_ALIASES.includes(p));
    expect(loose).toEqual([]);
  });
  test("bridge and figure aliases point at covered tokens (or are their listed literal)", () => {
    const wrong: string[] = [];
    for (const name of [...Object.keys(BRIDGE), ...FIGURE_ALIASES]) {
      const value = valueAt(TOKENS, ":root", name, 1440);
      if (value === undefined) {
        wrong.push(`${name} is allow-listed but :root does not define it`);
        continue;
      }
      const literal = BRIDGE[name];
      if (typeof literal === "string") {
        if (value.replace(/\s+/g, "") !== literal.replace(/\s+/g, "")) wrong.push(`${name} is ${value}, allow-list says ${literal}`);
        continue;
      }
      const alias = /^var\((--[\w-]+)\)$/.exec(value);
      if (!alias?.[1] || !covered.has(alias[1])) wrong.push(`${name} is ${value}: an alias must be var(--<covered token>)`);
    }
    expect(wrong).toEqual([]);
  });
});

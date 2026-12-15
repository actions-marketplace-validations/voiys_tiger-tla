/**
 * The figures contract, enforced. Picks up every figure automatically (src/figures/<id>/build.ts and the
 * fixtures under runtime/__fixtures__/) and every spec folder (src/figures/<id>/spec/).
 *   (a) every committed trace.gen.ts equals a fresh run of its specs through site/public/tiger-tla.wasm
 *   (b) every figure's FigureDef reads/poses/describes every state of every trace; every model step poses
 *       only parts and texts the art has; posedSvg works at every step; .art.ts, figures.css and
 *       static.gen.ts are in sync
 *   (c) the card: markup, the page-owner API (static.ts, the host filler fill.ts, the step list steps.ts), box parity, contrast
 *   (d) the vendored kit is build-time only, and verbatim
 */
import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { figureDirs, FIGURES_DIR, traceDirs, type FigureDir } from "./build/discover.ts";
import { renderView, stripComments } from "../../test/support/render.ts";
import { fillFigure } from "./fill.ts";
import { FigureSteps } from "./steps.ts";
import { MANIFEST, MANIFEST_IN_TERMS } from "./manifest.gen.ts";
import { manifestEntryOf, posedCardHtml, reservedCardHtml, viewBoxOf } from "./runtime/card.ts";
import { FIGURES } from "./registry.ts";
import { CONTROLS, figureCardHtml } from "./runtime/chrome.ts";
import { posedSvg } from "./runtime/stepper.ts";
import { isLiveTrace, liveTraceId, modelFromLive, modelFromTrace, traceFromLive } from "./runtime/trace.ts";
import type { CardMeta, FigureArt, FigureDef, FigureModels, StepperModel, Trace } from "./runtime/types.ts";
import { FIGURE_IDS, isFigureReady, type FigureId } from "./static.ts";
import { READY } from "./static.gen.ts";
import type { PosedCardOptions } from "./runtime/card.ts";

/** The full static card of a ready figure, posed at the last step (what the Worker's filler serves for `eager`). */
const staticCard = (id: FigureId, options: PosedCardOptions = {}): string => posedCardHtml(id, READY[id]!, options);
import { check, renderTraceModule, runFigureSpecs } from "../../scripts/build-traces.ts";
import { readyFigureIds, renderStaticModule, STATIC_PATH } from "../../scripts/build-figures.ts";

const SITE = join(FIGURES_DIR, "..", "..");
const ALL = figureDirs();
const REAL = figureDirs({ fixtures: false });

interface Loaded {
  readonly figure: FigureDir;
  readonly art: FigureArt;
  readonly MODELS: FigureModels;
  readonly CARD: CardMeta;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- views differ per figure
  readonly FIGURE?: FigureDef<any>;
  readonly TRACES?: Readonly<Record<string, Trace>>;
}

async function load(figure: FigureDir): Promise<Loaded> {
  const artPath = join(figure.dir, `${figure.id}.art.ts`);
  if (!existsSync(artPath)) throw new Error(`${relative(SITE, artPath)} missing: run \`bun run figures\``);
  const { ART } = (await import(artPath)) as { ART: FigureArt };
  const module = (await import(join(figure.dir, "model.ts"))) as Omit<Loaded, "figure" | "art" | "TRACES">;
  const tracePath = join(figure.dir, "trace.gen.ts");
  const traces = existsSync(tracePath) ? ((await import(tracePath)) as { TRACES: Readonly<Record<string, Trace>> }).TRACES : undefined;
  return { figure, art: ART, ...module, ...(traces ? { TRACES: traces } : {}) };
}

const idsIn = (svg: string, pattern: RegExp): Set<string> => new Set([...svg.matchAll(pattern)].map((match) => match[1]!));

function checkModel(name: string, model: StepperModel, art: FigureArt): void {
  expect(model.count, `${name}: count`).toBeGreaterThan(0);
  const parts = idsIn(art.svg, /<g data-part="([^"]+)"/g);
  const texts = idsIn(art.svg, /<text[^>]* data-text="([^"]+)"/g);
  let violations = 0;
  let positions = 0;
  for (let step = 0; step < model.count; step++) {
    const pose = model.stateAt(step);
    const info = model.infoAt(step);
    for (const key of [...Object.keys(pose.move), ...Object.keys(pose.on)]) expect(parts.has(key), `${name} step ${step}: no <g data-part="${key}"> in the art`).toBe(true);
    for (const key of Object.keys(pose.text)) expect(texts.has(key), `${name} step ${step}: no <text data-text="${key}"> in the art`).toBe(true);
    for (const [key, offset] of Object.entries(pose.move)) expect(offset.every(Number.isFinite), `${name} step ${step}: move.${key} is not finite`).toBe(true);
    expect(info.readout.trim().length, `${name} step ${step}: empty readout`).toBeGreaterThan(0);
    expect(info.spoken, `${name} step ${step}: spoken must be one plain sentence`).toMatch(/^[^\n]+[.!?]$/);
    if (info.position !== undefined) {
      positions++;
      expect(info.position.trim().length, `${name} step ${step}: empty position`).toBeGreaterThan(0);
      expect(info.spoken.startsWith(info.position), `${name} step ${step}: spoken repeats the position (the runtime adds it)`).toBe(false);
    }
    if (info.violated) violations++;
    expect(() => posedSvg(art, model, step), `${name} step ${step}: posedSvg`).not.toThrow();
  }
  expect(violations, `${name}: at most one violated step`).toBeLessThanOrEqual(1);
  expect([0, model.count], `${name}: give every step a position, or none`).toContain(positions);
}

describe("figures: discovery and registry", () => {
  test("every folder with a build.ts is registered and every registry entry has a build.ts", () => {
    expect(Object.keys(FIGURES).sort()).toEqual(REAL.map((figure) => figure.id));
  });
  test("the fixture is discovered but never registered", () => {
    expect(ALL.some((figure) => figure.fixture && figure.id === "demo")).toBe(true);
    expect(Object.keys(FIGURES)).not.toContain("demo");
  });
  test("spec folders without a figure are traced but need no registry line", () => {
    const traced = traceDirs({ fixtures: false }).map((dir) => dir.id);
    for (const dir of readdirSync(FIGURES_DIR)) {
      if (existsSync(join(FIGURES_DIR, dir, "spec")) && !["kit", "runtime", "build"].includes(dir)) expect(traced, dir).toContain(dir);
    }
    for (const id of traced.filter((id) => !existsSync(join(FIGURES_DIR, id, "build.ts")))) expect(Object.keys(FIGURES)).not.toContain(id);
  });
});

describe("figures: traces equal a fresh checker run (a)", () => {
  for (const figure of traceDirs()) {
    const path = join(figure.dir, "trace.gen.ts");
    if (!existsSync(join(figure.dir, "spec"))) continue;
    test(`${figure.id}: trace.gen.ts is byte-identical to the WASM output`, () => {
      const data = runFigureSpecs(figure);
      expect(data).not.toBeNull();
      expect(existsSync(path), `${relative(SITE, path)} missing: run \`bun run traces\``).toBe(true);
      expect(readFileSync(path, "utf8")).toBe(renderTraceModule(figure, data!));
    });
  }
});

describe("figures: models, art and markup agree (b)", () => {
  for (const figure of ALL) {
    test(`${figure.id}: every state of every trace reads, poses and describes; every pose matches the art`, async () => {
      const loaded = await load(figure);
      if (loaded.FIGURE) {
        expect(loaded.TRACES, `${figure.id}: FIGURE without trace.gen.ts`).toBeDefined();
        for (const trace of Object.values(loaded.TRACES ?? {})) {
          if (trace.states.length === 0) continue;
          checkModel(`${figure.id}/${trace.id}`, modelFromTrace(loaded.FIGURE, trace), loaded.art);
        }
      }
      checkModel(`${figure.id}/MODELS.default`, loaded.MODELS.default, loaded.art);
      if (loaded.MODELS.fixed) checkModel(`${figure.id}/MODELS.fixed`, loaded.MODELS.fixed, loaded.art);
      for (const field of ["title", "hint", "caption", "label"] as const) expect(loaded.CARD[field].trim().length, `${figure.id}: CARD.${field}`).toBeGreaterThan(0);
      const variants = loaded.CARD.variants;
      if (variants) expect(Boolean(variants.fixed), `${figure.id}: CARD.variants.fixed and MODELS.fixed come together`).toBe(Boolean(loaded.MODELS.fixed));
      const model = loaded.MODELS.default;
      const info = model.infoAt(model.count - 1);
      const html = figureCardHtml({ ...loaded.CARD, variants: undefined, id: figure.id, svg: posedSvg(loaded.art, model, model.count - 1), readout: info.readout, step: model.count - 1, count: model.count, spoken: info.spoken, violated: info.violated, interactive: true });
      expect(html).toContain('role="slider"');
    });
  }

  test("every .art.ts, the figures.css KIT block and static.gen.ts are in sync (figures:check)", () => {
    const run = Bun.spawnSync(["bun", "scripts/build-figures.ts", "--check"], { cwd: SITE, stdout: "pipe", stderr: "pipe" });
    expect(run.exitCode, `${run.stdout.toString()}${run.stderr.toString()}`).toBe(0);
    expect(readFileSync(STATIC_PATH, "utf8")).toBe(renderStaticModule(readyFigureIds()));
  });
});

// ---------------------------------------------------------------------------------------------------------
// (c) The card
// ---------------------------------------------------------------------------------------------------------

describe("figures: card chrome", () => {
  const base = { id: "x", fig: "Fig 1", title: "T", hint: "h", caption: "c", keys: ["term · what it is"], label: "L", svg: "<svg></svg>", readout: "r", spoken: "s.", violated: true };
  test("mountable card: inert until mounted (no focusable stage, controls disabled), every control named by COPY", () => {
    const html = figureCardHtml({ ...base, step: 2, count: 3 });
    expect(html).not.toContain("tabindex");
    expect(html).not.toContain('role="slider"');
    expect(html).toContain('data-stage data-label="L"');
    expect(html).toContain('<span class="fig-buttons fig-js">');
    for (const name of ["first", "prev", "next", "last"] as const) expect(html).toContain(`data-control="${name}" aria-label="${CONTROLS[name]}"`);
    expect(html).toMatch(/data-control="play" data-playing="false" disabled>Replay<\/button>/);
    expect(html).toContain('data-control="next" aria-label="Next step" aria-disabled="true" disabled');
    expect(html).toContain('data-control="first" aria-label="First step" aria-disabled="false"');
    expect(html).toContain('<span class="fig-stepcount fig-stack"><span class="fig-now" data-stepcount>Step 3 of 3</span><span class="fig-size" aria-hidden="true">Step 3 of 3</span></span>');
    expect(html).toContain('<p class="fig-sr" role="status" aria-live="polite" data-status></p>');
    expect(html).toContain('<span class="fig-key-term">term</span> · what it is');
    expect(figureCardHtml({ ...base, readout: "a · b", step: 0, count: 3 })).toContain("data-readout>a\u00a0· b</span>");
    expect(html).toContain("data-violated");
    for (const match of html.matchAll(/<button [^>]*>/g)) expect(match[0]).toMatch(/class="ui-btn ui-btn--(line|solid) fig-btn/);
  });
  test("interactive: the stage is a slider from the first byte, spoken `position: sentence`; the one counter is the position", () => {
    const html = figureCardHtml({ ...base, step: 0, count: 3, position: "Start", interactive: true });
    expect(html).toContain('tabindex="0" role="slider" aria-label="L" aria-valuemin="1" aria-valuemax="3" aria-valuenow="1" aria-valuetext="Start: s."');
    expect(html).toContain('<span class="fig-stepcount fig-stack"><span class="fig-now" data-stepcount>Start</span><span class="fig-size" aria-hidden="true">Start</span></span>');
    expect(html).toMatch(/data-control="play" data-playing="false">Play<\/button>/);
    expect(html.match(/Step \d+ of/g)).toBeNull();
  });
  test("stageLabel names the slider; the keyboard hint is aria-hidden, with the touch hint beside it", () => {
    const html = figureCardHtml({ ...base, stageLabel: "Stage words.", hintTouch: "TAP", step: 0, count: 3, interactive: true });
    expect(html).toContain('aria-label="Stage words."');
    expect(html).toContain('<span class="fig-hint" aria-hidden="true"><span class="fig-hint-keys">h</span><span class="fig-hint-touch">TAP</span></span>');
  });
  test("variants: one segmented control (aria-pressed, never a solid button); captions and legends per variant", () => {
    const variants = { default: { label: "A", caption: "cap A", keys: ["ka"] }, fixed: { label: "B", caption: "cap B", keys: ["kb"] } };
    const html = figureCardHtml({ ...base, variants, active: "fixed", step: 0, count: 3 });
    expect(html).toContain('<span class="fig-variants fig-js"><button type="button" class="fig-seg fig-variant" data-variant="default" aria-pressed="false" disabled>A</button><button type="button" class="fig-seg fig-variant" data-variant="fixed" aria-pressed="true" disabled>B</button></span>');
    expect(html).not.toContain("ui-btn--solid");
    expect(html).toContain('<div class="fig-caption-variant" data-for="default" hidden><ul class="fig-keys"><li>ka</li></ul><p>cap A</p></div>');
    expect(html).toContain('<div class="fig-caption-variant" data-for="fixed"><ul class="fig-keys"><li>kb</li></ul><p>cap B</p></div>');
    expect(html).toContain('data-variant="fixed"');
  });
  test("older callers: `variants: { active }` renders the fallback labels and one caption; no fig means no label", () => {
    const { fig: _fig, ...unnumbered } = base;
    const html = figureCardHtml({ ...unnumbered, variants: { active: "default" }, step: 0, count: 3, interactive: true });
    expect(html).toContain('aria-pressed="true">As written</button>');
    expect(html).toContain('aria-pressed="false">With the fix</button>');
    expect(html).not.toContain("data-for");
    expect(html).not.toContain("fig-label");
  });
  test("bad input fails loudly", () => {
    expect(() => figureCardHtml({ ...base, step: 3, count: 3 })).toThrow(/out of range/);
    expect(() => figureCardHtml({ ...base, active: "fixed", step: 0, count: 3 })).toThrow(/no fixed variant/);
  });
});

describe("figures: the page-owner API (static.ts, fill.ts, steps.ts)", () => {
  test("every card says its step in words: the last step's sentence, sized by every sentence of both variants", () => {
    for (const id of FIGURE_IDS.filter((candidate) => isFigureReady(candidate))) {
      const entry = MANIFEST[id]!;
      const all = [...new Set([...entry.steps.default, ...(entry.steps.fixed ?? [])].map((step) => step.spoken))];
      const escape = (text: string): string => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
      for (const html of [staticCard(id), reservedCardHtml(id, entry)]) {
        expect(html).toContain(`<p class="fig-say" data-say>${escape(entry.steps.default.at(-1)!.spoken)}</p>`);
        expect(html.match(/class="fig-say-size"/g)?.length).toBe(all.length);
      }
    }
  });
  test("a page's caption replaces the default variant's in every first frame (posed, reserved); the other variant keeps its own", () => {
    const caption = "ttla found these 7 steps. No shorter order breaks the rule.";
    const renders = (["eager", "near"] as const).map((load) => fillFigure({ "data-figure": "lease", "data-load": load, "data-caption": caption }));
    for (const html of renders) {
      expect(html).toContain(`<div class="fig-caption-variant" data-for="default">`);
      expect(html).toContain(`<p>${caption}</p></div>`);
      expect(html).toContain(MANIFEST.lease!.card.variants!.fixed!.caption);
      expect(html).not.toContain(MANIFEST.lease!.card.variants!.default.caption);
    }
  });
  test("the readout corner and the position hold every value they can take (sizers), so neither moves a row", () => {
    for (const id of FIGURE_IDS.filter((candidate) => isFigureReady(candidate))) {
      const entry = MANIFEST[id]!;
      const all = [...entry.steps.default, ...(entry.steps.fixed ?? [])];
      const html = staticCard(id);
      const readouts = new Set(all.map((step) => step.readout));
      const corner = html.slice(html.indexOf('<span class="fig-readout fig-stack">'), html.indexOf("</div>", html.indexOf('<span class="fig-readout fig-stack">')));
      expect(corner.match(/class="fig-size"/g)?.length ?? 0).toBe(readouts.size);
      const count = html.slice(html.indexOf('<span class="fig-stepcount fig-stack">'));
      expect((count.slice(0, count.indexOf("</span></span>") + 14).match(/class="fig-size"/g)?.length ?? 0) + 1).toBeGreaterThan(1);
    }
  });
  test("FigureId is exactly the registry", () => {
    expect([...FIGURE_IDS].sort() as string[]).toEqual(Object.keys(FIGURES).sort());
  });
  test("every registered figure is either ready or reported not ready, never a crash", () => {
    for (const id of FIGURE_IDS) {
      const ready = isFigureReady(id);
      expect(ready).toBe(READY[id] !== undefined);
      if (ready) expect(() => staticCard(id)).not.toThrow();
    }
    expect(Object.keys(READY).sort()).toEqual(readyFigureIds());
  });
  for (const id of FIGURE_IDS) {
    test(`${id}: the static card opens on the last step of each variant, with the page's label only`, () => {
      if (!isFigureReady(id)) return;
      const figure = READY[id]!;
      for (const variant of ["default", "fixed"] as const) {
        const model = variant === "fixed" ? figure.models.fixed : figure.models.default;
        if (!model) {
          expect(() => staticCard(id, { variant })).toThrow(/no fixed model/);
          continue;
        }
        const html = staticCard(id, { variant, fig: "Fig 7" });
        const last = model.count - 1;
        const info = model.infoAt(last);
        expect(html).toContain(posedSvg(figure.art, model, last));
        expect(html).toContain(`<span class="fig-label">Fig 7</span>`);
        expect(html).toContain(`data-variant="${variant}"`);
        expect(html).not.toContain("tabindex");
        expect(html).toMatch(/>Replay<\/button>/);
        if (info.position !== undefined) expect(html).toContain(`data-stepcount>${info.position.replace(/&/g, "&amp;")}</span>`);
      }
      expect(staticCard(id)).not.toContain("fig-label");
    });
  }
  test("the host's first frame: an eager host holds the full card, a near one the reserved card", () => {
    for (const id of FIGURE_IDS.filter((candidate) => isFigureReady(candidate))) {
      expect(fillFigure({ "data-figure": id, "data-load": "eager", "data-fig": "Fig 1" })).toBe(staticCard(id, { fig: "Fig 1" }));
      const near = fillFigure({ "data-figure": id, "data-load": "near", "data-fig": "Fig 1" });
      expect(near).toBe(reservedCardHtml(id, MANIFEST[id]!, { fig: "Fig 1" }));
      expect(near).toContain("data-reserve");
      expect(near).not.toContain('<g data-part="');
    }
  });
  test("the reserved card is the full card box for box: same classed elements in the same places, same stage ratio", () => {
    for (const id of FIGURE_IDS.filter((candidate) => isFigureReady(candidate))) {
      // A card without controls shows one model (the page's run is passed as the default).
      for (const [variant, controls] of [["default", true], ["fixed", true], ["default", false]] as const) {
        if (variant === "fixed" && !READY[id]!.models.fixed) continue;
        const full = posedCardHtml(id, READY[id]!, { variant, fig: "Fig 2", controls });
        const reserved = reservedCardHtml(id, MANIFEST[id]!, { variant, fig: "Fig 2", controls });
        const stageOf = (html: string): string => html.slice(html.indexOf("data-stage"), html.indexOf("</div>", html.indexOf("data-stage")));
        expect(full.replace(stageOf(full), "")).toBe(reserved.replace(stageOf(reserved), ""));
        // Inside the stage: the same <div data-stage …> and a root svg.iso-svg with the same viewBox (the drawing's box).
        const stageTag = (html: string): string => html.match(/<div class="fig-stage"[^>]*>/)![0];
        const rootSvg = (html: string): string => html.match(/<div class="fig-stage"[^>]*><svg [^>]*class="iso-svg" viewBox="([^"]+)"/)![1]!;
        expect(stageTag(reserved)).toBe(stageTag(full));
        expect(rootSvg(reserved)).toBe(rootSvg(full));
      }
    }
  });
  test("manifest.gen.ts: every ready figure, its reserved ratio is its drawing's viewBox, its words are its model's", () => {
    expect(Object.keys(MANIFEST).sort()).toEqual(Object.keys(READY).sort());
    for (const [id, parts] of Object.entries(READY)) {
      const entry = MANIFEST[id]!;
      expect(entry.viewBox).toBe(parts.art.svg.match(/^<svg[^>]* viewBox="([^"]+)"/)![1]!);
      const [, , w, h] = entry.viewBox.split(" ").map(Number);
      const [, , aw, ah] = viewBoxOf(parts.art).split(" ").map(Number);
      expect(w! / h!).toBe(aw! / ah!);
      expect(entry).toEqual(manifestEntryOf(parts));
      // In another word set: only a figure whose words have a term slot is there, said in that set.
      const state = manifestEntryOf(parts, "state");
      if (JSON.stringify(state) === JSON.stringify(entry)) expect(MANIFEST_IN_TERMS.state?.[id]).toBeUndefined();
      else expect(MANIFEST_IN_TERMS.state?.[id]).toEqual(state);
    }
  });
  test("FigureSteps: every step of both variants as position and sentence, each off until the figure is ready", async () => {
    const steps = async (id: FigureId): Promise<string> =>
      stripComments(
        await renderView((h) =>
          FigureSteps(h, { id, step: MANIFEST[id]!.steps.default.length - 1, variant: "default", open: false, ready: false, onPick: () => undefined as never, onToggle: undefined as never }),
        ),
      );
    const tag = (html: string, pattern: RegExp): ReadonlyArray<string> => [...html.matchAll(pattern)].map((match) => match[0]);
    for (const id of FIGURE_IDS.filter((candidate) => isFigureReady(candidate))) {
      const entry = MANIFEST[id]!;
      const html = await steps(id);
      const total = entry.steps.default.length + (entry.steps.fixed?.length ?? 0);
      // The served page is the app's first frame: every item in its box, off (but reachable) until the figure mounts.
      const items = tag(html, /<button [^>]*class="fig-step"[^>]*>/g);
      expect(items.length).toBe(total);
      for (const item of items) expect(item).toContain('aria-disabled="true"');
      const lists = tag(html, /<ol [^>]*>/g);
      expect(lists[0]).toContain('data-for="default"');
      expect(lists[0]).toContain(`aria-labelledby="fig-steps-${id}-summary"`);
      expect(lists[0]).not.toContain("hidden");
      if (entry.steps.fixed) expect(lists[1]).toMatch(/data-for="fixed"[^>]*hidden|hidden[^>]*data-for="fixed"/);
      const toggle = tag(html, /<button [^>]*class="fig-steps-toggle fig-js"[^>]*>/g)[0]!;
      expect(toggle).toContain('aria-expanded="false"');
      expect(toggle).toContain(`aria-controls="fig-steps-${id}-body"`);
      expect(html).not.toContain("<details");
      expect(html).not.toMatch(/aria-live|role="status"/);
    }
    expect(await steps("lease")).toContain("<span>All 7 steps</span>");
    expect(await steps("oversell")).toContain("<span>All 4 steps</span>");
    // The oracle's two runs have 6 and 7 lines: one summary per variant, the other hidden.
    expect(await steps("oracle")).toMatch(/<span data-for="default">All 6 lines<\/span><span (data-for="fixed" hidden|hidden data-for="fixed")>All 7 lines<\/span>/);
  });
});

// Contrast (DESIGN 5): every text on the plate, in both themes, from tokens.css and the figures.css ramp.
const TOKENS_CSS = readFileSync(join(FIGURES_DIR, "..", "tokens.css"), "utf8");
const FIGURES_CSS = readFileSync(join(FIGURES_DIR, "figures.css"), "utf8");

function declarations(css: string, selector: string): Record<string, string> {
  const start = css.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`no "${selector} {" block`);
  const body = css.slice(css.indexOf("{", start) + 1, css.indexOf("}", start));
  return Object.fromEntries([...body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1]!, m[2]!.trim()]));
}
const SITE_ROOT = declarations(TOKENS_CSS, ":root");
const THEMES = {
  light: { site: { ...declarations(TOKENS_CSS, ':root, :root[data-theme="light"]'), ...SITE_ROOT }, ramp: declarations(FIGURES_CSS, ".iso") },
  dark: {
    site: { ...declarations(TOKENS_CSS, ':root[data-theme="dark"]'), ...SITE_ROOT },
    ramp: { ...declarations(FIGURES_CSS, ".iso"), ...declarations(FIGURES_CSS, ':root[data-theme="dark"] .iso') },
  },
} as const;
type Rgb = readonly [number, number, number];
const hex = (value: string): Rgb => {
  if (!/^#[0-9a-f]{6}$/i.test(value)) throw new Error(`not #rrggbb: ${value}`);
  const n = Number.parseInt(value.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
function colour(theme: keyof typeof THEMES, name: string, depth = 0): Rgb {
  if (depth > 12) throw new Error(`var() cycle at ${name}`);
  const { site, ramp } = THEMES[theme];
  const raw = ramp[name as keyof typeof ramp] ?? site[name as keyof typeof site];
  if (raw === undefined) throw new Error(`${theme}: ${name} is not defined`);
  const ref = raw.match(/^var\((--[\w-]+)\)$/);
  if (ref) return colour(theme, ref[1]!, depth + 1);
  const mix = raw.match(/^color-mix\(in srgb, var\((--[\w-]+)\) ([\d.]+)%, var\((--[\w-]+)\)\)$/);
  if (mix) {
    const p = Number(mix[2]) / 100;
    const a = colour(theme, mix[1]!, depth + 1);
    const b = colour(theme, mix[3]!, depth + 1);
    return [0, 1, 2].map((i) => a[i]! * p + b[i]! * (1 - p)) as unknown as Rgb;
  }
  return hex(raw);
}
const luminance = (rgb: Rgb): number => {
  const c = rgb.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
};
const ratio = (a: Rgb, b: Rgb): number => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
};
const FILLS = ["--anatomy-card", "--anatomy-top", "--anatomy-face", "--anatomy-lit-top", "--anatomy-shade-0", "--anatomy-shade-1", "--anatomy-shade-2", "--anatomy-shade-3", "--anatomy-lit-shade"];
type Pair = readonly [fg: string, bg: string, floor: number, why: string];
const PLATE_PAIRS: ReadonlyArray<Pair> = [
  ["--fig-ink", "--fig-paper", 7, "Fig n, readout, position, button labels"],
  ["--fig-muted", "--fig-paper", 7, "title and hint corners (muted: AAA)"],
  ["--ink", "--panel-2", 7, "a button label while hovered"],
  ["--on-ink", "--ink", 7, "the pressed variant (solid)"],
  ["--faint", "--fig-paper", 4.5, "a disabled button's label"],
  ["--fig-muted", "--paper", 7, "caption and legend on a paper ground"],
  ["--fig-muted", "--panel", 7, "caption and legend on a panel ground"],
  ["--fig-ink", "--paper", 7, "legend terms on paper"],
  ...FILLS.map((fill): Pair => ["--anatomy-hi", fill, 4.5, "machine digits (tone hi) on the drawing"]),
  ...FILLS.map((fill): Pair => ["--fig-red-text", fill, 4.5, "a red machine digit (the violation)"]),
  ["--fig-rule", "--paper", 3, "the plate's frame on paper"],
  ["--fig-rule", "--fig-paper", 3, "the plate's frame against its own fill"],
  ["--fig-focus", "--fig-paper", 3, "focus ring inside the plate"],
  ["--anatomy-red", "--anatomy-top", 3, "a red lamp or receipt on the drawing"],
  ["--anatomy-green", "--anatomy-top", 3, "a green lamp on the drawing"],
];

describe("figures: contrast on the plate (DESIGN 5)", () => {
  for (const theme of ["light", "dark"] as const) {
    test(`${theme}: every text and meaningful mark meets its floor`, () => {
      const lines = PLATE_PAIRS.map(([fg, bg, floor, why]) => {
        const value = ratio(colour(theme, fg), colour(theme, bg));
        return `${theme} ${fg} on ${bg}: ${value.toFixed(2)} (>= ${floor}, ${why})${value + 1e-9 < floor ? "  FAIL" : ""}`;
      });
      if (process.env.CONTRAST_REPORT === "1") console.log(lines.join("\n"));
      expect(lines.filter((line) => line.endsWith("FAIL"))).toEqual([]);
    });
  }
  test("the ramp types no colour: only site tokens and color-mix of two", () => {
    const ramp = FIGURES_CSS.slice(FIGURES_CSS.indexOf("/* ==== 1. TOKENS"), FIGURES_CSS.indexOf("/* ==== 2. KIT"));
    expect(ramp.match(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/gi)).toBeNull();
    const chrome = FIGURES_CSS.slice(FIGURES_CSS.indexOf("/* ==== 3. CHROME"));
    expect(chrome.match(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/gi)).toBeNull();
  });
  test("dark machines are lit: every face is lighter than the plate, the top lightest, the side shades distinct", () => {
    const plate = luminance(colour("dark", "--anatomy-card"));
    const faces = ["--anatomy-shade-0", "--anatomy-shade-1", "--anatomy-shade-2", "--anatomy-shade-3", "--anatomy-face", "--anatomy-top"].map((name) => [name, luminance(colour("dark", name))] as const);
    for (const [name, value] of faces) expect(value, `${name} vs the plate`).toBeGreaterThan(plate);
    const values = faces.map(([, value]) => value);
    expect([...values].sort((a, b) => a - b)).toEqual(values);
    expect(new Set(values.map((value) => value.toFixed(5))).size).toBe(values.length);
  });
    test("the dark ramp is the same with data-theme and with a dark system", () => {
    expect(declarations(FIGURES_CSS, ':root:not([data-theme]) .iso')).toEqual(declarations(FIGURES_CSS, ':root[data-theme="dark"] .iso'));
  });
});

describe("figures: live results drive a figure", () => {
  test("modelFromLive: a real WASM counterexample with a `<figure>.<kind>-live` id the figure understands", async () => {
    const { FIGURE } = (await import("./oversell/model.ts")) as { FIGURE: FigureDef<unknown> };
    const spec = join(FIGURES_DIR, "oversell", "spec");
    const result = check(readFileSync(join(spec, "buggy.tla"), "utf8"), readFileSync(join(spec, "buggy.cfg"), "utf8"));
    const model = modelFromLive(FIGURE, "buggy", result, { spec: "Oversell" });
    const last = model.count - 1;
    expect(model.infoAt(last).violated).toBe(true);
    expect(model.infoAt(last).readout).toContain("NoOversell broken");
    const trace = traceFromLive("oversell", "buggy", result);
    expect(trace.id).toBe(liveTraceId("oversell", "buggy"));
    expect(trace.id).toBe("oversell.buggy-live");
    expect(isLiveTrace(trace)).toBe(true);
    expect(trace.purpose).toBe("counterexample");
  });
  test("a run that passed has no path: it says so instead of drawing nothing", () => {
    const spec = join(FIGURES_DIR, "oversell", "spec");
    const result = check(readFileSync(join(spec, "fixed.tla"), "utf8"), readFileSync(join(spec, "fixed.cfg"), "utf8"));
    expect(() => traceFromLive("oversell", "fixed", result)).toThrow(/passed/);
  });
});

describe("figures: the kit is build-time only and verbatim (d)", () => {
  const KIT_SHA = "e9fc988c61a11bfac1f097e62419915ea86b2130ab091f1b50c0e019c907e253";
  test("iso-kit.ts is upstream anatomy@1482e84 byte for byte below its one @ts-nocheck line", () => {
    const text = readFileSync(join(FIGURES_DIR, "kit", "iso-kit.ts"), "utf8");
    const [first, ...rest] = text.split("\n");
    expect(first).toStartWith("// @ts-nocheck");
    expect(createHash("sha256").update(rest.join("\n")).digest("hex")).toBe(KIT_SHA);
  });
  test("only build.ts files, src/figures/build/ and site/scripts/ import the kit", () => {
    const offenders: string[] = [];
    const walk = (dir: string): void => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (name === "node_modules" || name === "dist") continue;
        if (statSync(path).isDirectory()) walk(path);
        else if (/\.(ts|tsx|js|mjs)$/.test(name) && !path.includes(`${sep}figures${sep}kit${sep}`)) {
          const text = readFileSync(path, "utf8");
          if (!/from\s+["'][^"']*(?:figures\/kit|\/kit)\/iso-kit(?:\.ts)?["']|import\(\s*["'][^"']*\/kit\/iso-kit/.test(text)) continue;
          const rel = relative(SITE, path).split(sep).join("/");
          const allowed = rel.endsWith("/build.ts") || rel.startsWith("src/figures/build/") || rel.startsWith("scripts/");
          if (!allowed) offenders.push(rel);
        }
      }
    };
    walk(join(SITE, "src"));
    walk(join(SITE, "scripts"));
    expect(offenders).toEqual([]);
  });
});

// Type-level: the API names page owners code against today.
const _api: ReadonlyArray<FigureId> = FIGURE_IDS;
void _api;

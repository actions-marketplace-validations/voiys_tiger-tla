/**
 * The figures contract, enforced. Picks up every figure automatically (src/figures/<id>/build.ts and the
 * fixtures under runtime/__fixtures__/) and passes with zero real figures.
 *   (a) every committed trace.gen.ts equals a fresh run of its specs through site/public/tiger-tla.wasm
 *   (b) every figure's FigureDef reads/poses/describes every state of every trace; every model step poses
 *       only parts and texts the art has; posedSvg works at every step; .art.ts and figures.css are in sync
 *   (c) the vendored kit is build-time only, and verbatim
 */
import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { figureDirs, FIGURES_DIR, type FigureDir } from "./build/discover.ts";
import { FIGURES } from "./registry.ts";
import { figureCardHtml } from "./runtime/chrome.ts";
import { posedSvg } from "./runtime/stepper.ts";
import { modelFromTrace } from "./runtime/trace.ts";
import type { CardMeta, FigureArt, FigureDef, FigureModels, StepperModel, Trace } from "./runtime/types.ts";
import { renderTraceModule, runFigureSpecs } from "../../scripts/build-traces.ts";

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
  for (let step = 0; step < model.count; step++) {
    const pose = model.stateAt(step);
    const info = model.infoAt(step);
    for (const key of [...Object.keys(pose.move), ...Object.keys(pose.on)]) expect(parts.has(key), `${name} step ${step}: no <g data-part="${key}"> in the art`).toBe(true);
    for (const key of Object.keys(pose.text)) expect(texts.has(key), `${name} step ${step}: no <text data-text="${key}"> in the art`).toBe(true);
    for (const [key, offset] of Object.entries(pose.move)) expect(offset.every(Number.isFinite), `${name} step ${step}: move.${key} is not finite`).toBe(true);
    expect(info.readout.trim().length, `${name} step ${step}: empty readout`).toBeGreaterThan(0);
    expect(info.spoken, `${name} step ${step}: spoken must be one plain sentence`).toMatch(/^[^\n]+[.!?]$/);
    if (info.violated) violations++;
    expect(() => posedSvg(art, model, step), `${name} step ${step}: posedSvg`).not.toThrow();
  }
  expect(violations, `${name}: at most one violated step`).toBeLessThanOrEqual(1);
}

describe("figures: discovery and registry", () => {
  test("every real figure directory is registered and every registry entry has a directory", () => {
    expect(Object.keys(FIGURES).sort()).toEqual(REAL.map((figure) => figure.id));
  });
  test("the fixture is discovered but never registered", () => {
    expect(ALL.some((figure) => figure.fixture && figure.id === "demo")).toBe(true);
    expect(Object.keys(FIGURES)).not.toContain("demo");
  });
});

describe("figures: traces equal a fresh checker run (a)", () => {
  for (const figure of ALL) {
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
      for (const field of ["fig", "title", "hint", "caption", "label"] as const) expect(loaded.CARD[field].trim().length, `${figure.id}: CARD.${field}`).toBeGreaterThan(0);
      const html = figureCardHtml({ ...loaded.CARD, id: figure.id, svg: posedSvg(loaded.art, loaded.MODELS.default, 0), readout: "r", step: 0, count: loaded.MODELS.default.count, spoken: "s.", violated: false, interactive: true });
      expect(html).toContain('role="slider"');
    });
  }

  test("every .art.ts and the figures.css KIT block are in sync with build.ts (figures:check)", () => {
    const run = Bun.spawnSync(["bun", "scripts/build-figures.ts", "--check"], { cwd: SITE, stdout: "pipe", stderr: "pipe" });
    expect(run.exitCode, `${run.stdout.toString()}${run.stderr.toString()}`).toBe(0);
  });
});

describe("figures: card chrome", () => {
  const base = { id: "x", fig: "Fig 1", title: "T", hint: "h", caption: "c", keys: ["k"], label: "L", svg: "<svg></svg>", readout: "r", spoken: "s.", violated: true };
  test("interactive card: slider stage, five real buttons with names, step text, empty live region", () => {
    const html = figureCardHtml({ ...base, step: 0, count: 3, interactive: true, variants: { active: "default" } });
    expect(html).toContain('tabindex="0" role="slider"');
    for (const name of ["first", "prev", "play", "next", "last"]) expect(html).toMatch(new RegExp(`<button type="button"[^>]* data-control="${name}" aria-label="[^"]+"`));
    expect(html).toContain('<span class="fig-stepcount" data-stepcount>Step 1 of 3</span>');
    expect(html).toContain('<p class="fig-sr" role="status" aria-live="polite" data-status></p>');
    expect(html).toContain('data-variant="default" aria-pressed="true">As written');
    expect(html).toContain('data-variant="fixed" aria-pressed="false">With the fix');
    expect(html).toContain("<figcaption");
    expect(html).toContain("data-violated");
  });
  test("no-JS card: nothing focusable, no slider", () => {
    const html = figureCardHtml({ ...base, step: 2, count: 3, interactive: false });
    expect(html).not.toContain("tabindex");
    expect(html).not.toContain("<button");
    expect(html).toContain("Step 3 of 3");
  });
  test("class names are fig- or iso- prefixed", () => {
    const html = figureCardHtml({ ...base, step: 0, count: 3, interactive: true, variants: { active: "fixed" } });
    for (const match of html.matchAll(/class="([^"]+)"/g)) for (const name of match[1]!.split(/\s+/)) expect(name).toMatch(/^(fig-|iso)/);
  });
});

describe("figures: the kit is build-time only and verbatim (c)", () => {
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

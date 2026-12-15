/**
 * session.gen.ts must equal a fresh run of data.build.ts (the real @tiger-tla/core TraceSession over
 * spec/*.ndjson), the same way figures.test.ts diffs every trace.gen.ts against a fresh checker run.
 */
import { expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { generatedFiles } from "../../../scripts/build-traces.ts";
import { findFigure } from "../build/discover.ts";
import { spokenText } from "../runtime/chrome.ts";
import { ART } from "./oracle.art.ts";
import { CAPTION_FIXED, CARD, MODELS } from "./model.ts";
import { RUNS } from "./session.gen.ts";

test("oracle: every *.gen.ts from data.build.ts is byte-identical to a fresh TraceSession run", async () => {
  const figure = findFigure("oracle");
  const files = await generatedFiles(figure);
  expect(files).not.toBeNull();
  for (const [name, text] of Object.entries(files!)) {
    const path = join(figure.dir, name);
    expect(existsSync(path), `${name} missing: run \`bun run traces\``).toBe(true);
    expect(readFileSync(path, "utf8"), `${name} is stale: run \`bun run traces\``).toBe(text);
  }
});

test("oracle: the two runs end the way the figure says (diverged at a line with exit 20; passed with exit 0)", () => {
  const last = RUNS.diverging.lines[RUNS.diverging.lines.length - 1]!;
  expect(last.status).toBe("diverged");
  expect(last.candidates).toBe(0);
  expect(MODELS.default.count).toBe(last.line);
  expect(MODELS.default.infoAt(MODELS.default.count - 1).violated).toBe(true);
  expect(RUNS.conforming.finish?.exitCode).toBe(0);
  expect(MODELS.fixed!.count).toBe(RUNS.conforming.log.length);
  for (let step = 0; step < MODELS.fixed!.count; step++) expect(MODELS.fixed!.infoAt(step).violated).toBe(false);
  expect(MODELS.fixed!.stateAt(MODELS.fixed!.count - 1).on["lamp-pass"]).toBe(true);
});

test("oracle: one counter, Line n of 7 in both runs; readouts carry no counter; spoken `position: sentence`", () => {
  const lines = RUNS.diverging.log.length;
  expect(Array.from({ length: MODELS.default.count }, (_, step) => MODELS.default.infoAt(step).position)).toEqual(Array.from({ length: MODELS.default.count }, (_, i) => `Line ${i + 1} of ${lines}`));
  expect(Array.from({ length: MODELS.fixed!.count }, (_, step) => MODELS.fixed!.infoAt(step).position)).toEqual(Array.from({ length: MODELS.fixed!.count }, (_, i) => `Line ${i + 1} of ${lines}`));
  for (const model of [MODELS.default, MODELS.fixed!]) for (let step = 0; step < model.count; step++) expect(model.infoAt(step).readout).not.toMatch(/^line \d|of \d+|states fit/i);
  expect(MODELS.default.infoAt(MODELS.default.count - 1).readout).toBe("charges: expected 1, observed 2");
  expect(MODELS.fixed!.infoAt(MODELS.fixed!.count - 1).readout).toBe("GetReply · every line allowed");
  expect(MODELS.default.infoAt(4).readout).toBe("ServerCharges · 2 pins up");
  expect(spokenText(MODELS.default.infoAt(5), 5, MODELS.default.count)).toBe(`Line 6 of ${lines}: Line 6 shows a second charge for the same payment, so every pin drops and ttla stops here.`);
});

test("oracle: card words per variant (the passing run's caption ending is its own); the drawing label is the art's; no figure label", () => {
  expect(CARD.fig).toBeUndefined();
  expect(CARD.title).toBe("ONE PAYMENT, CHECKED LINE BY LINE");
  expect(CARD.variants?.default.label).toBe("A run with two charges");
  expect(CARD.variants?.fixed?.label).toBe("A run with one charge");
  expect(CARD.variants?.fixed?.caption).toBe(CAPTION_FIXED);
  expect(CAPTION_FIXED.endsWith(`All ${RUNS.conforming.log.length} lines are allowed.`)).toBe(true);
  expect(CARD.variants?.default.caption.endsWith("Line 6 shows a second charge for the same payment. Every pin drops and ttla stops there.")).toBe(true);
  expect(CARD.stageLabel).toBe(`Log check, ${RUNS.diverging.log.length} lines. Arrow keys step, Home and End jump to the ends, Space plays.`);
  expect(ART.svg).toContain(`aria-label="${CARD.label}"`);
});

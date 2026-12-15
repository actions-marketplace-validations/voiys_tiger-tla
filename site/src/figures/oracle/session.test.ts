/**
 * session.gen.ts must equal a fresh run of data.build.ts (the real @tiger-tla/core TraceSession over
 * spec/*.ndjson), the same way figures.test.ts diffs every trace.gen.ts against a fresh checker run.
 */
import { expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { generatedFiles } from "../../../scripts/build-traces.ts";
import { findFigure } from "../build/discover.ts";
import { MODELS } from "./model.ts";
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

import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";

import { collectSpecs, renderSpecsModule, SPECS_PATH } from "../../scripts/build-specs.ts";
import { SPECS } from "./specs.gen.ts";

describe("figure specs module", () => {
  test("specs.gen.ts matches the spec files on disk (run `bun scripts/build-specs.ts`)", () => {
    expect(existsSync(SPECS_PATH)).toBe(true);
    expect(readFileSync(SPECS_PATH, "utf8")).toBe(renderSpecsModule(collectSpecs()));
  });

  test("every entry names its module, so a download can be called <module>.tla", () => {
    for (const [id, kinds] of Object.entries(SPECS)) {
      for (const [kind, spec] of Object.entries(kinds)) {
        expect(spec.module, `${id}.${kind}`).toMatch(/^[A-Z]\w*$/);
        expect(spec.tla, `${id}.${kind}`).toContain(`MODULE ${spec.module}`);
        expect(spec.cfg.length, `${id}.${kind}`).toBeGreaterThan(0);
      }
    }
  });
});

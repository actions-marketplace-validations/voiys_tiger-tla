#!/usr/bin/env bun
/**
 * Deterministically populates `site/public/` from the read-only sources in the
 * repo (`zig-out/bin`, `docs/`) and from the site's own generated modules (the
 * spec files the home page offers as downloads, `public/specs/`). Never writes
 * outside `site/public/` and never runs `zig build`: if the wasm is missing it
 * fails loudly and tells you which command to run.
 *
 *   bun run scripts/sync-assets.ts          # sync (idempotent, skips unchanged files)
 *   bun run scripts/sync-assets.ts --check  # verify public/ is in sync, exit 1 if not
 */
import { createHash } from "node:crypto";
import { existsSync, readdirSync, statSync } from "node:fs";
import { mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";

import { SPEC_FILES } from "../src/pages/landing/copy.ts";

const SITE_DIR = path.resolve(import.meta.dir, "..");
const REPO_DIR = path.resolve(SITE_DIR, "..");
const PUBLIC_DIR = path.join(SITE_DIR, "public");
const CHECK_ONLY = process.argv.includes("--check");

/** Hand-written files that live in public/ and must never be generated. */
const TRACKED_PUBLIC_FILES = new Set(["_headers"]);

interface Patch {
  readonly description: string;
  readonly find: string;
  readonly replace: string;
}

interface SyncEntry {
  /** Candidate sources relative to the repo root; the first existing one wins. */
  readonly sources: ReadonlyArray<string>;
  /** Destination relative to site/public/. */
  readonly dest: string;
  readonly patches?: ReadonlyArray<Patch>;
  readonly validate?: (bytes: Uint8Array, source: string) => void;
}

class SyncError extends Error {}

const fail = (message: string): never => {
  throw new SyncError(message);
};

const WASM_MAGIC = [0x00, 0x61, 0x73, 0x6d];

const validateWasm = (bytes: Uint8Array, source: string): void => {
  if (bytes.byteLength < 8) fail(`${source} is only ${bytes.byteLength} bytes; not a wasm module`);
  for (let i = 0; i < WASM_MAGIC.length; i += 1) {
    if (bytes[i] !== WASM_MAGIC[i]) fail(`${source} does not start with the \\0asm magic header`);
  }
};

const ENTRIES: ReadonlyArray<SyncEntry> = [
  {
    sources: ["zig-out/bin/tiger-tla.wasm", "docs/tiger-tla.wasm"],
    dest: "tiger-tla.wasm",
    validate: validateWasm,
  },
  { sources: ["docs/editor.bundle.js"], dest: "editor.bundle.js" },
  {
    sources: ["docs/worker.js"],
    dest: "worker.js",
    patches: [
      {
        description: "load tiger-tla.wasm from the site root so nested routes (/learn/01-states, /p/:id) resolve it",
        find: 'fetch("tiger-tla.wasm")',
        replace: 'fetch("/tiger-tla.wasm")',
      },
    ],
  },
  { sources: ["docs/presets.js"], dest: "presets.js" },
  { sources: ["docs/bus.js"], dest: "bus.js" },
  { sources: ["docs/visualizer.js"], dest: "visualizer.js" },
  { sources: ["docs/visualizer.css"], dest: "visualizer.css" },
  // Favicons: drawn for the site, sources in site/src/assets/brand/ (see its README.md).
  { sources: ["site/src/assets/brand/favicon.svg"], dest: "favicon.svg" },
  { sources: ["site/src/assets/brand/favicon.ico"], dest: "favicon.ico" },
  { sources: ["site/src/assets/brand/favicon.png"], dest: "favicon.png" },
  { sources: ["site/src/assets/brand/favicon-32.png"], dest: "favicon-32.png" },
  { sources: ["site/src/assets/brand/apple-touch-icon.png"], dest: "apple-touch-icon.png" },
];

/** Files earlier versions of this script wrote and nothing reads any more (the old landing page's data). */
const RETIRED_PUBLIC_FILES: ReadonlyArray<string> = ["stats.json", "benchmarks.js", "progression.md"];

/**
 * The spec files the home page links as downloads (`/specs/Oversell.tla`, ...), written from
 * src/figures/specs.gen.ts through the page's own list. The CLI requires a file named after its
 * module, so the names come from each spec's `MODULE` header. `public/_headers` serves them as
 * plain text with `Content-Disposition: attachment`.
 */
const SPECS_DEST_DIR = "specs";

interface GeneratedFile {
  readonly dest: string;
  readonly source: string;
  readonly text: string;
}

const specFiles = (): ReadonlyArray<GeneratedFile> =>
  Object.entries(SPEC_FILES).flatMap(([id, spec]) => {
    const header = spec.tla.split("\n")[0] ?? "";
    if (header !== `---- MODULE ${spec.module} ----`) fail(`specs.gen.ts ${id}: first line ${JSON.stringify(header)} does not declare MODULE ${spec.module}`);
    if (!spec.tla.endsWith("\n") || !spec.cfg.endsWith("\n")) fail(`specs.gen.ts ${id}: a spec file does not end with a newline`);
    return [
      { dest: `${SPECS_DEST_DIR}/${spec.module}.tla`, source: `SPECS.${id} (src/figures/specs.gen.ts)`, text: spec.tla },
      { dest: `${SPECS_DEST_DIR}/${spec.module}.cfg`, source: `SPECS.${id} (src/figures/specs.gen.ts)`, text: spec.cfg },
    ];
  });

/** Every docs/graph/*.js module is mirrored to public/graph/ (stale extras are removed). */
const GRAPH_SOURCE_DIR = "docs/graph";
const GRAPH_DEST_DIR = "graph";

const SKILL_SOURCE_DIR = "skills/tiger-tla";
const SKILL_DEST_DIR = "skills";
const SKILL_GEN_REL = "src/content/agent/skill.gen.ts";

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let j = 0; j < 8; j += 1) c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[i] = c >>> 0;
  }
  return table;
})();

const crc32 = (bytes: Uint8Array): number => {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.byteLength; i += 1) {
    c = (CRC32_TABLE[(c ^ (bytes[i] ?? 0)) & 0xff] ?? 0) ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
};

/** Stored-entry deterministic ZIP archive (fixed DOS timestamp 1980-01-01 00:00:00, sorted entries). */
const buildDeterministicZip = (entries: ReadonlyArray<{ readonly name: string; readonly bytes: Uint8Array }>): Uint8Array => {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const cdParts: Uint8Array[] = [];
  let offset = 0;
  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name);
    const data = entry.bytes;
    const crc = crc32(data);
    const lfh = new Uint8Array(30 + nameBytes.byteLength);
    const lv = new DataView(lfh.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0, true);
    lv.setUint16(8, 0, true);
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0x0021, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, data.byteLength, true);
    lv.setUint32(22, data.byteLength, true);
    lv.setUint16(26, nameBytes.byteLength, true);
    lv.setUint16(28, 0, true);
    lfh.set(nameBytes, 30);
    localParts.push(lfh, data);

    const cdh = new Uint8Array(46 + nameBytes.byteLength);
    const cv = new DataView(cdh.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0x0021, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, data.byteLength, true);
    cv.setUint32(24, data.byteLength, true);
    cv.setUint16(28, nameBytes.byteLength, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0o100644 << 16, true);
    cv.setUint32(42, offset, true);
    cdh.set(nameBytes, 46);
    cdParts.push(cdh);
    offset += lfh.byteLength + data.byteLength;
  }
  const cdSize = cdParts.reduce((sum, part) => sum + part.byteLength, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const total = offset + cdSize + eocd.byteLength;
  const out = new Uint8Array(total);
  let pos = 0;
  for (const part of [...localParts, ...cdParts, eocd]) {
    out.set(part, pos);
    pos += part.byteLength;
  }
  return out;
};

const frontMatterField = (skillMd: string, field: "name" | "description"): string => {
  const block = /^---\n([\s\S]*?)\n---\n/.exec(skillMd)?.[1];
  const value = block === undefined ? undefined : new RegExp(`^${field}: (.+)$`, "m").exec(block)?.[1]?.trim();
  if (value === undefined || value === "") return fail(`${SKILL_SOURCE_DIR}/SKILL.md front matter has no \`${field}:\` line`);
  return value;
};

interface SkillBundle {
  readonly archiveDest: string;
  readonly archiveBytes: Uint8Array;
  readonly genSource: string;
  readonly refCount: number;
}

const buildSkillBundle = async (): Promise<SkillBundle> => {
  const skillDir = path.join(REPO_DIR, SKILL_SOURCE_DIR);
  const rootPath = path.join(skillDir, "SKILL.md");
  if (!existsSync(rootPath)) fail(`missing ${SKILL_SOURCE_DIR}/SKILL.md`);
  const skillMd = await readFile(rootPath, "utf8");
  const skillName = frontMatterField(skillMd, "name");
  const skillDescription = frontMatterField(skillMd, "description");

  const refsDir = path.join(skillDir, "references");
  if (!existsSync(refsDir)) fail(`missing ${SKILL_SOURCE_DIR}/references/`);
  const refNames = (await readdir(refsDir)).filter((name) => name.endsWith(".md")).sort();
  if (refNames.length === 0) fail(`${SKILL_SOURCE_DIR}/references/ has no .md guides`);

  const encoder = new TextEncoder();
  const refs: Record<string, string> = {};
  const zipEntries: Array<{ readonly name: string; readonly bytes: Uint8Array }> = [
    { name: "SKILL.md", bytes: encoder.encode(skillMd) },
  ];
  for (const name of refNames) {
    const content = await readFile(path.join(refsDir, name), "utf8");
    refs[name] = content;
    zipEntries.push({ name: `references/${name}`, bytes: encoder.encode(content) });
  }

  const archiveBytes = buildDeterministicZip(zipEntries);
  const archiveHash = sha256(archiveBytes);
  const archiveFile = `tiger-tla-${archiveHash.slice(0, 8)}.zip`;
  const archiveDest = `${SKILL_DEST_DIR}/${archiveFile}`;
  const archivePath = `/${archiveDest}`;
  const archiveDigest = `sha256:${archiveHash}`;

  const refLines = refNames.map((name) => `  ${JSON.stringify(name)}: ${JSON.stringify(refs[name])},`).join("\n");
  const genSource = [
    "// Generated by site/scripts/sync-assets.ts from skills/tiger-tla/. Do not edit by hand.",
    `export const SKILL_NAME = ${JSON.stringify(skillName)};`,
    `export const SKILL_DESCRIPTION = ${JSON.stringify(skillDescription)};`,
    `export const SKILL_MD = ${JSON.stringify(skillMd)};`,
    `export const SKILL_ARCHIVE_PATH = ${JSON.stringify(archivePath)};`,
    `export const SKILL_ARCHIVE_DIGEST = ${JSON.stringify(archiveDigest)};`,
    "export const SKILL_REFERENCES: Readonly<Record<string, string>> = {",
    refLines,
    "};",
    "",
  ].join("\n");

  return { archiveDest, archiveBytes, genSource, refCount: refNames.length };
};

const removeStaleSkillArchives = async (keepDest: string): Promise<ReadonlyArray<string>> => {
  const destDir = path.join(PUBLIC_DIR, SKILL_DEST_DIR);
  if (!existsSync(destDir)) return [];
  const keep = path.basename(keepDest);
  const stale = (await readdir(destDir)).filter((name) => name !== keep);
  if (!CHECK_ONLY) {
    await Promise.all(stale.map((name) => rm(path.join(destDir, name), { force: true })));
  }
  return stale.map((name) => `${SKILL_DEST_DIR}/${name}`);
};

const writeSiteFileIfChanged = async (rel: string, source: string, bytes: Uint8Array): Promise<SyncResult> => {
  const destPath = path.join(SITE_DIR, rel);
  const existing = existsSync(destPath) ? new Uint8Array(await readFile(destPath)) : null;
  if (existing !== null && sha256(existing) === sha256(bytes)) {
    return { dest: rel, source, bytes: bytes.byteLength, status: "unchanged" };
  }
  if (CHECK_ONLY) {
    return { dest: rel, source, bytes: bytes.byteLength, status: "out-of-sync" };
  }
  await mkdir(path.dirname(destPath), { recursive: true });
  await writeFile(destPath, bytes);
  return { dest: rel, source, bytes: bytes.byteLength, status: "written" };
};

const sha256 = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");

const applyPatches = (text: string, patches: ReadonlyArray<Patch>, source: string): string => {
  let out = text;
  for (const patch of patches) {
    const occurrences = out.split(patch.find).length - 1;
    if (occurrences !== 1) {
      fail(
        `patch "${patch.description}" expected exactly 1 occurrence of ${JSON.stringify(patch.find)} in ${source}, found ${occurrences}. ` +
          "The upstream file changed; update scripts/sync-assets.ts.",
      );
    }
    out = out.replace(patch.find, patch.replace);
  }
  return out;
};

interface SyncResult {
  readonly dest: string;
  readonly source: string;
  readonly bytes: number;
  readonly status: "written" | "unchanged" | "out-of-sync";
}

const syncOne = async (entry: SyncEntry): Promise<SyncResult> => {
  const source = entry.sources.find((candidate) => existsSync(path.join(REPO_DIR, candidate)));
  if (source === undefined) {
    const hint = entry.dest === "tiger-tla.wasm" ? " Build it first with `zig build wasm` from the repo root." : "";
    return fail(`missing source for public/${entry.dest}; looked for ${entry.sources.join(", ")}.${hint}`);
  }
  const sourcePath = path.join(REPO_DIR, source);
  let bytes: Uint8Array = new Uint8Array(await readFile(sourcePath));
  if (bytes.byteLength === 0) fail(`${source} is empty`);
  if (entry.patches !== undefined && entry.patches.length > 0) {
    const patched = applyPatches(new TextDecoder().decode(bytes), entry.patches, source);
    bytes = new TextEncoder().encode(patched);
  }
  entry.validate?.(bytes, source);
  return writeIfChanged(entry.dest, source, bytes);
};

/** Writes `bytes` to public/<dest> unless it already holds them (in --check mode only compares). */
const writeIfChanged = async (dest: string, source: string, bytes: Uint8Array): Promise<SyncResult> => {
  const destPath = path.join(PUBLIC_DIR, dest);
  const existing = existsSync(destPath) ? new Uint8Array(await readFile(destPath)) : null;
  if (existing !== null && sha256(existing) === sha256(bytes)) {
    return { dest, source, bytes: bytes.byteLength, status: "unchanged" };
  }
  if (CHECK_ONLY) {
    return { dest, source, bytes: bytes.byteLength, status: "out-of-sync" };
  }
  await mkdir(path.dirname(destPath), { recursive: true });
  await writeFile(destPath, bytes);
  return { dest, source, bytes: bytes.byteLength, status: "written" };
};

/** Files in public/specs/ that the page no longer offers, plus the retired files. */
const removeStaleGenerated = async (specs: ReadonlyArray<GeneratedFile>): Promise<ReadonlyArray<string>> => {
  const stale: string[] = RETIRED_PUBLIC_FILES.filter((name) => existsSync(path.join(PUBLIC_DIR, name)));
  const specDir = path.join(PUBLIC_DIR, SPECS_DEST_DIR);
  if (existsSync(specDir)) {
    const keep = new Set(specs.map((file) => path.basename(file.dest)));
    for (const name of await readdir(specDir)) if (!keep.has(name)) stale.push(`${SPECS_DEST_DIR}/${name}`);
  }
  if (!CHECK_ONLY) await Promise.all(stale.map((name) => rm(path.join(PUBLIC_DIR, name), { force: true })));
  return stale;
};

const graphEntries = async (): Promise<ReadonlyArray<SyncEntry>> => {
  const dir = path.join(REPO_DIR, GRAPH_SOURCE_DIR);
  if (!existsSync(dir)) fail(`missing ${GRAPH_SOURCE_DIR}/`);
  const files = (await readdir(dir)).filter((name) => name.endsWith(".js")).sort();
  if (files.length === 0) fail(`${GRAPH_SOURCE_DIR}/ has no .js modules`);
  return files.map((name) => ({
    sources: [`${GRAPH_SOURCE_DIR}/${name}`],
    dest: `${GRAPH_DEST_DIR}/${name}`,
  }));
};

const removeStaleGraphModules = async (expected: ReadonlyArray<SyncEntry>): Promise<ReadonlyArray<string>> => {
  const destDir = path.join(PUBLIC_DIR, GRAPH_DEST_DIR);
  if (!existsSync(destDir)) return [];
  const keep = new Set(expected.map((entry) => path.basename(entry.dest)));
  const stale = (await readdir(destDir)).filter((name) => !keep.has(name));
  if (!CHECK_ONLY) {
    await Promise.all(stale.map((name) => rm(path.join(destDir, name), { force: true })));
  }
  return stale.map((name) => `${GRAPH_DEST_DIR}/${name}`);
};

/** Warn (never fail) when a Zig source is newer than the wasm we copied. */
const wasmStalenessWarning = (wasmSource: string): string | null => {
  const wasmMtime = statSync(path.join(REPO_DIR, wasmSource)).mtimeMs;
  const srcDir = path.join(REPO_DIR, "src");
  if (!existsSync(srcDir)) return null;
  const newer: Array<string> = [];
  const walk = (dir: string): void => {
    for (const dirent of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, dirent.name);
      if (dirent.isDirectory()) walk(full);
      else if (dirent.name.endsWith(".zig") && statSync(full).mtimeMs > wasmMtime) {
        newer.push(path.relative(REPO_DIR, full));
      }
    }
  };
  walk(srcDir);
  if (newer.length === 0) return null;
  const sample = newer.slice(0, 3).join(", ");
  return `${wasmSource} is older than ${newer.length} Zig source file(s) (${sample}${newer.length > 3 ? ", ..." : ""}); run \`zig build wasm\` to refresh it`;
};

const countPresets = async (): Promise<number> => {
  const mod = (await import(path.join(PUBLIC_DIR, "presets.js"))) as { PRESETS?: ReadonlyArray<unknown> };
  if (!Array.isArray(mod.PRESETS)) fail("public/presets.js does not export a PRESETS array");
  return mod.PRESETS?.length ?? 0;
};

const main = async (): Promise<void> => {
  await mkdir(PUBLIC_DIR, { recursive: true });
  const graph = await graphEntries();
  const all = [...ENTRIES, ...graph];
  const results: Array<SyncResult> = [];
  for (const entry of all) {
    if (TRACKED_PUBLIC_FILES.has(entry.dest)) fail(`refusing to generate tracked file public/${entry.dest}`);
    results.push(await syncOne(entry));
  }
  const specs = specFiles();
  for (const file of specs) {
    if (TRACKED_PUBLIC_FILES.has(file.dest)) fail(`refusing to generate tracked file public/${file.dest}`);
    results.push(await writeIfChanged(file.dest, file.source, new TextEncoder().encode(file.text)));
  }
  const skill = await buildSkillBundle();
  results.push(await writeIfChanged(skill.archiveDest, SKILL_SOURCE_DIR, skill.archiveBytes));
  results.push(await writeSiteFileIfChanged(SKILL_GEN_REL, SKILL_SOURCE_DIR, new TextEncoder().encode(skill.genSource)));
  const stale = [
    ...(await removeStaleGraphModules(graph)),
    ...(await removeStaleGenerated(specs)),
    ...(await removeStaleSkillArchives(skill.archiveDest)),
  ];

  for (const tracked of TRACKED_PUBLIC_FILES) {
    if (!existsSync(path.join(PUBLIC_DIR, tracked))) fail(`tracked file public/${tracked} is missing`);
  }

  const wasm = results.find((result) => result.dest === "tiger-tla.wasm");
  const wasmBytes = (await stat(path.join(PUBLIC_DIR, "tiger-tla.wasm")).catch(() => null))?.size ?? 0;

  const labelOf = (dest: string): string => (dest.startsWith("src/") ? dest : `public/${dest}`);
  const width = Math.max(...results.map((result) => labelOf(result.dest).length));
  for (const result of results) {
    console.log(`${result.status.padEnd(11)} ${labelOf(result.dest).padEnd(width)}  ${String(result.bytes).padStart(9)} B  <- ${result.source}`);
  }
  for (const name of stale) console.log(`${CHECK_ONLY ? "stale" : "removed"}     public/${name}`);

  if (wasm !== undefined) {
    const warning = wasmStalenessWarning(wasm.source);
    if (warning !== null) console.warn(`warning: ${warning}`);
  }

  const outOfSync = results.filter((result) => result.status === "out-of-sync");
  if (CHECK_ONLY && (outOfSync.length > 0 || stale.length > 0)) {
    console.error(`sync-assets --check: ${outOfSync.length + stale.length} file(s) out of sync; run \`bun run sync-assets\``);
    process.exit(1);
  }

  if (!CHECK_ONLY) {
    if (wasmBytes === 0) fail("public/tiger-tla.wasm is missing or empty after sync");
    const presets = await countPresets();
    console.log(`ok: public/tiger-tla.wasm ${wasmBytes} B, ${presets} presets, ${graph.length} graph modules, ${specs.length} spec files, 1+${skill.refCount} skill bundle`);
  }
};

main().catch((error: unknown) => {
  console.error(`sync-assets failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});

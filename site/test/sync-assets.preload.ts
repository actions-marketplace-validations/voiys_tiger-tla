/**
 * Runs once before `bun test`. The tests read `public/tiger-tla.wasm` and the other synced files,
 * which only `bun run build` used to create, so on a fresh checkout dozens of tests failed for a
 * reason none of them named. Syncing takes about 60 ms when nothing changed; a missing wasm stops
 * here with the command to run.
 */
import path from "node:path";

const siteDir = path.resolve(import.meta.dir, "..");
const run = Bun.spawnSync(["bun", "run", "scripts/sync-assets.ts"], { cwd: siteDir, stdout: "pipe", stderr: "pipe" });
if (run.exitCode !== 0) {
  throw new Error(`[test] scripts/sync-assets.ts failed, so the tests cannot run:\n${run.stderr.toString().trim() || run.stdout.toString().trim()}`);
}

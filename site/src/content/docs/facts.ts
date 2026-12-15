/**
 * Compatibility view of the canonical facts module (src/facts.ts) for docs
 * articles. Nothing is typed here: every value is read from FACTS, so an
 * article that interpolates `FACTS.install.unix` keeps working and can never
 * drift. New code should import `FACTS`, `fmt` and `CLAIMS` from
 * `../../facts.ts` directly.
 */
import { FACTS as CANONICAL, fmt } from "../../facts.ts";

export const FACTS = {
  version: CANONICAL.version,
  release: fmt.version(),
  zig: CANONICAL.zig,
  license: CANONICAL.license,
  repo: CANONICAL.repo.url,
  releases: CANONICAL.repo.latestReleaseUrl,
  install: {
    unix: CANONICAL.install.unix,
    windows: CANONICAL.install.windows,
    npx: CANONICAL.install.npx,
    npmSdk: CANONICAL.install.npmSdk,
    brew: CANONICAL.install.brew,
    nix: CANONICAL.install.nix,
    mise: CANONICAL.install.mise,
    agentSkill: CANONICAL.install.agentSkill,
    /** `uses:` value only; always pair it with `with: version: ${release}` (the action's default is an older release). */
    action: CANONICAL.install.actionUses,
  },
} as const;

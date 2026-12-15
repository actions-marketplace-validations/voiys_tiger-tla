/**
 * Shared kit for the Chapter 5–8 toys.
 *
 * Module scope is pure: the Edge Worker reaches this file through
 * chapters/index.ts -> part2.ts -> ch0X.ts, so nothing here may touch
 * window/document or import CSS at import time. Every DOM helper below only
 * runs when a toy is mounted in the browser.
 */
import type { ToyMountContext } from "../../../contracts.ts";

export { parseFunctionValue, unquote } from "../engine/toyKit.ts";
// The pure half moved to engine/source.ts (chapter data should import it from there).
export {
  BLANK,
  actionMatches,
  baseAction,
  cfgHas,
  checkerProblem,
  createStudioSync,
  defineSpec,
  definitionBody,
  parseSetValue,
  parseTuple,
  specSource,
  splitPlusCal,
  squash,
  stripTlaComments,
  type RowMeta,
  type SpecHeader,
  type SpecRow,
  type StudioState,
} from "../engine/source.ts";
import { actionMatches } from "../engine/source.ts";

// ============================================================================
// Runtime helpers for the Ch 5–8 toys (they sit on toys/chrome.ts; styles in toys/toys.css)
// ============================================================================

/** An action button on the chrome plus the spec tag it fires. */
export interface TaggedButton {
  readonly node: HTMLButtonElement;
  readonly tag: string;
}

/** Marks hovered-elsewhere and the-step-that-led-here on action buttons (enabled state is the toy's `disabled`). */
export const markTagged = (buttons: ReadonlyArray<TaggedButton>, ctx: ToyMountContext): void => {
  for (const button of buttons) {
    button.node.dataset.hot = String(actionMatches(button.tag, ctx.highlightedAction));
    button.node.dataset.active = String(actionMatches(button.tag, ctx.activeAction));
  }
};

/** Merge a partial context update into the current one. */
export const mergeCtx = (current: ToyMountContext, next: Partial<ToyMountContext>): ToyMountContext => ({
  ...current,
  ...next,
});

/**
 * Starts a scripted run only once the studio has the checker's first result.
 * The checker loads on first use; a script started before that would race the
 * studio replaying the queued steps (and the toy would snap back mid-script).
 * `run` asks the studio for a state (fires Init) and waits; `poll` from the
 * toy's `update` starts it when the result is in; `cancel` on Reset or a
 * manual step.
 */
export const createReadyGate = (): {
  readonly run: (ctx: ToyMountContext, start: () => void) => void;
  readonly poll: (ctx: ToyMountContext) => void;
  readonly cancel: () => void;
} => {
  let pending: (() => void) | null = null;
  return {
    run: (ctx, start) => {
      if (ctx.wasmResult !== null) {
        pending = null;
        start();
        return;
      }
      pending = start;
      ctx.onFireAction("Init");
    },
    poll: (ctx) => {
      if (pending === null || ctx.wasmResult === null) return;
      const start = pending;
      pending = null;
      start();
    },
    cancel: () => {
      pending = null;
    },
  };
};

/**
 * Test-only: drives the lesson engine with the REAL checker (site/public/tiger-tla.wasm through
 * scripts/build-traces.ts `check`, one fresh instance per run, the same flags the browser worker uses).
 * Effects are queued, so a test chooses the interleaving: deliver a check now, later, never; fire a timer
 * or let it go stale. Imported only by the lesson's tests (node:fs comes in through build-traces).
 */
import type { WasmCheckRequest, WasmCheckResult } from "../../../contracts.ts";
import { check } from "../../../../scripts/build-traces.ts";
import { initialState, step, type LessonEffect, type LessonEvent, type LessonState } from "./engine.ts";
import type { LessonProgress } from "./lessons.ts";
import { panelView, type PanelView } from "./panel.ts";
import type { LessonScript } from "./script.ts";
import { startRun } from "./start.ts";

const FLAG_NO_DEADLOCK = 4;
const FLAG_GRAPH = 32;

/** One real check, as the browser's worker runs it. */
export const realCheck = (request: WasmCheckRequest): WasmCheckResult => ({
  ...(check(request.tla, request.cfg, (request.deadlock ? 0 : FLAG_NO_DEADLOCK) | FLAG_GRAPH) as unknown as Omit<WasmCheckResult, "elapsed_ms">),
  elapsed_ms: 0,
});

export interface PendingCheck {
  readonly id: number;
  readonly request: WasmCheckRequest;
}

export class Driver {
  state: LessonState;
  readonly checks: Array<PendingCheck> = [];
  readonly timers: Array<{ readonly token: number; readonly ms: number }> = [];
  readonly reports: Array<LessonProgress> = [];
  readonly navigations: Array<string> = [];
  readonly focusPrimary: Array<number> = [];
  /** Every request the checker was asked for, in order. */
  readonly asked: Array<WasmCheckRequest> = [];
  /** Every view after every event (what the reader saw, in order), with the state it came from. */
  readonly views: Array<PanelView> = [];
  readonly states: Array<LessonState> = [];

  constructor(readonly script: LessonScript) {
    this.state = initialState(script, startRun());
    this.views.push(this.view());
    this.states.push(this.state);
  }

  view(): PanelView {
    return panelView(this.script, this.state);
  }

  send(event: LessonEvent): this {
    const next = step(this.script, this.state, event);
    this.state = next.state;
    for (const effect of next.effects) this.effect(effect);
    this.views.push(this.view());
    this.states.push(this.state);
    return this;
  }

  private effect(effect: LessonEffect): void {
    switch (effect.kind) {
      case "check":
        this.checks.push({ id: effect.id, request: effect.request });
        this.asked.push(effect.request);
        return;
      case "wait":
        this.timers.push({ token: effect.token, ms: effect.ms });
        return;
      case "report":
        this.reports.push(effect.progress);
        return;
      case "navigate":
        this.navigations.push(effect.href);
        return;
      case "focus-primary":
        this.focusPrimary.push(this.views.length);
        return;
    }
  }

  /** Answer the oldest check in flight with the real checker. */
  deliver(): WasmCheckResult {
    const pending = this.checks.shift();
    if (pending === undefined) throw new Error("no check in flight");
    const result = realCheck(pending.request);
    this.send({ kind: "checked", id: pending.id, result });
    return result;
  }

  /** Fire the oldest timer (stale ones are the engine's to ignore). */
  fire(): this {
    const timer = this.timers.shift();
    if (timer === undefined) throw new Error("no timer");
    return this.send({ kind: "tick", token: timer.token });
  }

  /** Deliver every check and fire every timer until nothing is pending. */
  settle(limit = 200): this {
    for (let round = 0; round < limit; round += 1) {
      if (this.checks.length > 0) this.deliver();
      else if (this.timers.length > 0) this.fire();
      else return this;
    }
    throw new Error("the lesson did not settle");
  }

  press(): this {
    return this.send({ kind: "primary" });
  }
}

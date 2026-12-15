/**
 * Chapter 8 toy: two ATMs on one account, then a recorded log checked line by
 * line.
 *
 * Panel 1 shows the PlusCal labels of the spec on screen (each label is one
 * atomic step) and lets you interleave two ATMs against a shared balance
 * meter, using the translated actions (`check(i)`/`deduct(i)` for the
 * starter, `withdraw(i)` for the fix). When the balance goes below 0 the
 * meter's needle and number turn red and the sentence says NoOverdraft broke.
 * Panel 2 replays NDJSON logs line by line against the fixed BankATM model
 * with a JavaScript port of conform's matching rule: keep every model state
 * consistent with the log so far; no matching successor means divergence
 * (exit 20). The WASM build exports wasm_check and wasm_pcal_translate only,
 * so this replay is simulated and the panel says so. Every preset's exit code
 * was checked against the native CLI.
 *
 * Primary: "Both ATMs check first". DOM only inside the mount.
 */
import { type BilingualSpec, type ToyController, type ToyMountContext } from "../../../contracts.ts";
import { FACTS } from "../../../facts.ts";
import { createSpringSet, html, r2, STEP_PACE_MS, svg } from "../engine/motion.ts";
import { createToyChrome } from "./chrome.ts";
import { baseAction, createReadyGate, createStudioSync, markTagged, mergeCtx, parseTuple, unquote, type TaggedButton } from "./ch05to08-kit.ts";

// ============================================================================
// Pure model + conformance engine (no DOM)
// ============================================================================

const AMT = 7;
const PROCS = [1, 2] as const;
type Proc = (typeof PROCS)[number];

interface AtmState {
  readonly balance: number;
  readonly pc: Readonly<Record<Proc, string>>;
}

/** True when the spec uses the single atomic withdraw: label (the fixed spec). */
export const usesAtomicWithdraw = (spec: BilingualSpec): boolean =>
  spec.lines.some((line) => line.tla.trim() === "withdraw:");

const initialAtm = (atomic: boolean): AtmState => ({
  balance: 10,
  pc: atomic ? { 1: "withdraw", 2: "withdraw" } : { 1: "check", 2: "check" },
});

type Step = "check" | "deduct" | "withdraw";

/** Reads `balance` / `pc` from a studio graph state; null when the spec on screen uses other shapes. */
export const atmFromValues = (values: Readonly<Record<string, string>>, atomic: boolean): AtmState | null => {
  const raw = values.balance;
  const balance = raw !== undefined && /^-?\d+$/.test(raw.trim()) ? Number(raw) : Number.NaN;
  const pc = parseTuple(values.pc)?.map(unquote);
  const allowed = atomic ? ["withdraw", "Done"] : ["check", "deduct", "Done"];
  if (!Number.isInteger(balance) || pc === undefined || pc.length !== PROCS.length) return null;
  const [pc1, pc2] = pc;
  if (pc1 === undefined || pc2 === undefined || !allowed.includes(pc1) || !allowed.includes(pc2)) return null;
  return { balance, pc: { 1: pc1, 2: pc2 } };
};

const sameAtm = (a: AtmState, b: AtmState): boolean => a.balance === b.balance && PROCS.every((p) => a.pc[p] === b.pc[p]);

const atmEnabled = (st: AtmState, step: Step, p: Proc): boolean => st.pc[p] === step;

const atmApply = (st: AtmState, step: Step, p: Proc): AtmState => {
  switch (step) {
    case "check":
      return { balance: st.balance, pc: { ...st.pc, [p]: st.balance >= AMT ? "deduct" : "Done" } };
    case "deduct":
      return { balance: st.balance - AMT, pc: { ...st.pc, [p]: "Done" } };
    case "withdraw":
      return st.balance >= AMT
        ? { balance: st.balance - AMT, pc: { ...st.pc, [p]: "Done" } }
        : { balance: st.balance, pc: { ...st.pc, [p]: "Done" } };
  }
};

/** Successors of the translated fixed BankATM Next (withdraw(self) \/ Terminating). */
const conformSuccessors = (st: AtmState): ReadonlyArray<{ readonly action: string; readonly state: AtmState }> => {
  const out: Array<{ action: string; state: AtmState }> = [];
  for (const p of PROCS) if (st.pc[p] === "withdraw") out.push({ action: `withdraw(${p})`, state: atmApply(st, "withdraw", p) });
  if (PROCS.every((p) => st.pc[p] === "Done")) out.push({ action: "Terminating", state: st });
  return out;
};

const SPEC_VARS = ["balance", "amt", "pc"] as const;

type Observation = Readonly<Record<string, unknown>>;

/** JSON <-> model value matching for the three BankATM variables (conform's table, restricted). */
const matches = (st: AtmState, obs: Observation): boolean => {
  if ("balance" in obs && obs.balance !== st.balance) return false;
  if ("pc" in obs) {
    const pc = obs.pc;
    if (typeof pc !== "object" || pc === null || Array.isArray(pc)) return false;
    const entries = pc as Record<string, unknown>;
    const keys = Object.keys(entries).filter((k) => k !== "...");
    if (!("..." in entries) && keys.length !== PROCS.length) return false;
    for (const k of keys) {
      const p = Number(k) as Proc;
      if (p !== 1 && p !== 2) return false;
      if (entries[k] !== st.pc[p]) return false;
    }
  }
  if ("amt" in obs) {
    const amt = obs.amt;
    if (typeof amt !== "object" || amt === null) return false;
    for (const value of Object.values(amt as Record<string, unknown>)) if (value !== AMT) return false;
  }
  return true;
};

export type LineVerdict =
  | { readonly kind: "match"; readonly via: string }
  | { readonly kind: "diverged"; readonly expected: string }
  | { readonly kind: "parse_error"; readonly message: string };

export interface ConformRun {
  readonly verdicts: ReadonlyArray<LineVerdict>;
  /** Final verdict once every line is consumed (or the run stopped early). */
  readonly exitCode: number | null;
  readonly summary: string;
}

const describe = (st: AtmState): string => `balance = ${st.balance}, pc = <<"${st.pc[1]}", "${st.pc[2]}">>`;

/**
 * Replays the first `upTo` lines of an NDJSON trace. Mirrors `ttla conform`
 * (and `--trace`, which adds coverage gates such as --require-all-fields).
 */
export const replayTrace = (lines: ReadonlyArray<string>, upTo: number, requireAllFields: boolean): ConformRun => {
  const verdicts: Array<LineVerdict> = [];
  let candidates: ReadonlyArray<AtmState> = [initialAtm(true)];
  const observed = new Set<string>();
  const n = Math.min(upTo, lines.length);
  for (let i = 0; i < n; i += 1) {
    const raw = lines[i] ?? "";
    let obs: Observation;
    try {
      const parsed: unknown = JSON.parse(raw);
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
        verdicts.push({ kind: "parse_error", message: "an observation must be a JSON object" });
        return { verdicts, exitCode: 21, summary: `line ${i + 1}: observation is not a JSON object → exit 21` };
      }
      obs = parsed as Observation;
    } catch {
      verdicts.push({ kind: "parse_error", message: "not valid JSON" });
      return { verdicts, exitCode: 21, summary: `line ${i + 1}: not valid JSON → exit 21 (trace parse error)` };
    }
    for (const key of Object.keys(obs)) observed.add(key);
    if (i === 0) {
      const next = candidates.filter((st) => matches(st, obs));
      if (next.length === 0) {
        const expected = candidates.map(describe).join(" | ");
        verdicts.push({ kind: "diverged", expected });
        return { verdicts, exitCode: 20, summary: `line 1 matches no initial state (${expected}) → exit 20` };
      }
      candidates = next;
      verdicts.push({ kind: "match", via: "Init" });
      continue;
    }
    const steps = candidates.flatMap(conformSuccessors);
    const hits = steps.filter((s) => matches(s.state, obs));
    if (hits.length === 0) {
      const expected = steps.map((s) => `${s.action}: balance = ${s.state.balance}`).join(" | ") || "no step enabled";
      verdicts.push({ kind: "diverged", expected });
      return {
        verdicts,
        exitCode: 20,
        summary: `line ${i + 1}: no spec step matches ${raw.trim()} (spec allows ${expected}) → exit 20 (diverged)`,
      };
    }
    candidates = hits.map((h) => h.state);
    verdicts.push({ kind: "match", via: [...new Set(hits.map((h) => h.action))].join(" | ") });
  }
  if (n < lines.length) return { verdicts, exitCode: null, summary: `${n} of ${lines.length} lines replayed` };
  if (requireAllFields) {
    const missing = SPEC_VARS.filter((v) => !observed.has(v));
    if (missing.length > 0) {
      return {
        verdicts,
        exitCode: 23,
        summary: `every line matched, but --require-all-fields: ${missing.join(", ")} never observed → exit 23 (coverage failed)`,
      };
    }
  }
  return { verdicts, exitCode: 0, summary: `all ${lines.length} lines are a behavior of BankATM → exit 0` };
};

const L1 = '{"balance": 10, "pc": {"1": "withdraw", "2": "withdraw"}}';
const L2 = '{"balance": 3, "pc": {"1": "Done", "2": "withdraw"}}';

export interface TracePreset {
  readonly id: string;
  readonly label: string;
  readonly command: string;
  readonly requireAllFields: boolean;
  readonly lines: ReadonlyArray<string>;
  /** Exit code the native tiger-tla 0.9.0 CLI returns for this file. */
  readonly expectedExit: number;
}

export const TRACE_PRESETS: ReadonlyArray<TracePreset> = [
  {
    id: "clean",
    label: "Clean log",
    command: "ttla conform BankATM.tla trace.ndjson",
    requireAllFields: false,
    lines: [L1, L2, '{"balance": 3, "pc": {"1": "Done", "2": "Done"}}'],
    expectedExit: 0,
  },
  {
    id: "overdraft",
    label: "Overdraft log (-4)",
    command: "ttla conform BankATM.tla trace.ndjson",
    requireAllFields: false,
    lines: [L1, L2, '{"balance": -4, "pc": {"1": "Done", "2": "Done"}}'],
    expectedExit: 20,
  },
  {
    id: "injected",
    label: 'Inject {"balance": 99}',
    command: "ttla conform BankATM.tla trace.ndjson",
    requireAllFields: false,
    lines: [L1, '{"balance": 99}'],
    expectedExit: 20,
  },
  {
    id: "truncated",
    label: "Truncated line",
    command: "ttla conform BankATM.tla trace.ndjson",
    requireAllFields: false,
    lines: [L1, '{"balance": 3, "pc": '],
    expectedExit: 21,
  },
  {
    id: "coverage",
    label: "Clean log + --require-all-fields",
    command: "ttla --trace trace.ndjson --require-all-fields BankATM.tla",
    requireAllFields: true,
    lines: [L1, L2, '{"balance": 3, "pc": {"1": "Done", "2": "Done"}}'],
    expectedExit: 23,
  },
];

const CI_SNIPPET = [
  `- uses: ${FACTS.install.actionUses}`,
  "  with:",
  `    version: ${FACTS.install.actionVersionInput}`,
  "- run: ttla pcal BankATM.tla",
  "- run: ttla BankATM.tla",
  "- run: ttla conform BankATM.tla trace.ndjson",
].join("\n");

/** One plain sentence for a state of the BankATM spec (studio values). */
export const describeAtm = (values: Readonly<Record<string, string>>): string => {
  const raw = values.balance;
  const pc = parseTuple(values.pc)?.map(unquote) ?? [];
  const where = (step: string | undefined, n: number): string =>
    step === "Done" ? `ATM ${n} is done` : step === "deduct" ? `ATM ${n} checked and is about to take the money` : `ATM ${n} is at ${step ?? "?"}`;
  return `The balance is ${raw ?? "?"}. ${where(pc[0], 1)}, and ${where(pc[1], 2)}.`;
};

export const labelAtm = (values: Readonly<Record<string, string>>): string => {
  const pc = parseTuple(values.pc)?.map(unquote) ?? [];
  const short = (step: string | undefined): string => ({ check: "chk", deduct: "ded", withdraw: "wd", Done: "done" })[step ?? ""] ?? "?";
  return `${values.balance ?? "?"} · ${short(pc[0])} ${short(pc[1])}`;
};

const EXIT_NAME: Readonly<Record<number, string>> = { 0: "matches", 20: "diverged", 21: "unreadable line", 23: "a field never logged" };

const METER = { x: 40, y: 40, w: 300 } as const;
const METER_UNIT = 10;
const meterX = (balance: number): number => METER.x + METER.w / 2 + balance * METER_UNIT;

export const mountTraceConformanceToy = (host: HTMLElement, initialCtx: ToyMountContext): ToyController => {
  let ctx = initialCtx;
  let atomic = usesAtomicWithdraw(ctx.spec);
  let atm = initialAtm(atomic);
  const studio = createStudioSync();
  const gate = createReadyGate();
  const timers = new Set<ReturnType<typeof setTimeout>>();
  let preset: TracePreset = TRACE_PRESETS[0] as TracePreset;
  let cursor = 0;

  const chrome = createToyChrome(host, { onHover: (action) => ctx.onHoverAction(action === null ? null : baseAction(action)) });
  chrome.stage.classList.add("toy-stage--panels");

  // ---- Panel 1a: the PlusCal labels -----------------------------------------
  const code = html("ol", { class: "toy-code", "aria-label": "The PlusCal algorithm. A marked line is a label: one atomic step." });
  const actionsNote = html("p", { class: "toy-note" });
  const plusPanel = html("div", { class: "toy-sub" }, html("p", { class: "toy-sub-title" }, "Atomic steps"), code, actionsNote);

  // ---- Panel 1b: the shared balance -----------------------------------------
  const meter = svg("svg", {
    viewBox: "39 7 302 124",
    role: "img",
    "aria-label": "A balance meter from -10 to 10 with a needle at the account's balance, and the step each ATM is at.",
    preserveAspectRatio: "xMinYMid meet",
  });
  meter.append(svg("line", { class: "k-line", x1: METER.x, y1: METER.y + 20, x2: METER.x + METER.w, y2: METER.y + 20 }));
  for (let b = -10; b <= 10; b += 5) {
    meter.append(
      svg("line", { class: "k-line", x1: meterX(b), y1: METER.y + 14, x2: meterX(b), y2: METER.y + 26 }),
      svg("text", { class: "k-text k-text--muted", x: meterX(b), y: METER.y + 44, "text-anchor": "middle" }, String(b)),
    );
  }
  const needle = svg("path", { class: "k-solid", d: "M -6 0 L 6 0 L 0 12 Z" });
  const balanceText = svg("text", { class: "k-text", x: 190, y: 22, "text-anchor": "middle" });
  const pcTexts = PROCS.map((p, i) => {
    const t = svg("text", { class: "k-text", x: METER.x, y: 104 + i * 22 });
    meter.append(t);
    return t;
  });
  meter.append(needle, balanceText);
  const atmPanel = html("div", { class: "toy-sub" }, html("p", { class: "toy-sub-title" }, "One account, two ATMs, 7 each"), meter);
  chrome.stage.append(plusPanel, atmPanel);

  // ---- Panel 2: the log replay ---------------------------------------------
  const presetGroup = html("div", { class: "toy-buttons", role: "group", "aria-label": "Logs to replay" });
  const presetButtons = TRACE_PRESETS.map((p) => {
    const b = html("button", { type: "button", class: "ui-btn ui-btn--line toy-btn", "aria-pressed": "false" }, p.label);
    presetGroup.append(b);
    return { p, b };
  });
  const commandLine = html("p", { class: "toy-note" });
  const log = html("ol", { class: "toy-log", "aria-label": "Log lines and what the check found" });
  const stepBtn = html("button", { type: "button", class: "ui-btn ui-btn--line toy-btn" }, "Check the next line");
  const runBtn = html("button", { type: "button", class: "ui-btn ui-btn--line toy-btn" }, "Check every line");
  const rewindBtn = html("button", { type: "button", class: "ui-btn ui-btn--line toy-btn" }, "Start over");
  const verdictLine = html("p", { class: "toy-say", role: "status", "aria-live": "polite" });
  const ci = html("pre", { class: "toy-code", tabindex: "0", "aria-label": "GitHub Actions steps" });
  ci.textContent = CI_SNIPPET;
  const conformPanel = html(
    "div",
    { class: "toy-sub" },
    html("p", { class: "toy-sub-title" }, "Check a recorded log"),
    presetGroup,
    commandLine,
    log,
    html("div", { class: "toy-buttons" }, stepBtn, runBtn, rewindBtn),
    verdictLine,
    html("p", { class: "toy-note" }, "These logs come from the fixed program, so each machine's label is withdraw and they are checked against the fixed spec. This replay runs in JavaScript with the same matching rule and exit codes as ttla conform. Run the command on your machine for real logs."),
    ci,
  );
  chrome.root.append(conformPanel);

  const listeners: Array<() => void> = [];
  const on = (node: HTMLElement, handler: () => void): void => {
    node.addEventListener("click", handler);
    listeners.push(() => node.removeEventListener("click", handler));
  };
  for (const { p, b } of presetButtons) {
    on(b, () => {
      preset = p;
      cursor = 0;
      renderConform();
    });
  }
  on(stepBtn, () => {
    cursor = Math.min(preset.lines.length, cursor + 1);
    renderConform();
  });
  on(runBtn, () => {
    cursor = preset.lines.length;
    renderConform();
  });
  on(rewindBtn, () => {
    cursor = 0;
    renderConform();
  });

  // ---- ATM controls --------------------------------------------------------
  let atmButtons: Array<TaggedButton & { readonly step: Step; readonly p: Proc }> = [];
  chrome.primary("Both ATMs check first", () => gate.run(ctx, runInterleave));
  const atmGroups = PROCS.map((p) => chrome.group(`ATM ${p}`));
  chrome.button("Reset the ATMs", () => {
    gate.cancel();
    resetAtm(true);
  });

  const springs = createSpringSet((get) => {
    needle.setAttribute("transform", `translate(${r2(meterX(get("bal")))} ${METER.y + 2})`);
  });

  const renderPlusCal = (): void => {
    code.replaceChildren();
    const lines = ctx.spec.lines.filter((l) => l.line >= 4 && l.line <= 14);
    for (const line of lines) {
      const row = html("li", {}, line.tla === "" ? " " : line.tla);
      row.dataset.yield = String(/^\s*\w+:/.test(line.tla));
      if (line.actionTag !== undefined) row.dataset.action = line.actionTag;
      code.append(row);
    }
    actionsNote.textContent = atomic
      ? "ttla pcal turns this into one step per ATM, withdraw: no other ATM can run between the check and the subtraction."
      : "ttla pcal turns this into two steps per ATM, check and deduct: the other ATM can run in between.";
  };

  const STEP_WORD: Readonly<Record<Step, string>> = { check: "Check balance", deduct: "Take money", withdraw: "Withdraw" };

  const buildAtmButtons = (): void => {
    for (const b of atmButtons) b.node.remove();
    atmButtons = [];
    const steps: ReadonlyArray<Step> = atomic ? ["withdraw"] : ["check", "deduct"];
    PROCS.forEach((p, i) => {
      // One button group per ATM, built with the actors: a missing one is a build bug.
      const group = atmGroups[i];
      if (group === undefined) throw new Error(`[toy ch08] no button group for ATM ${p}`);
      for (const step of steps) {
        const tag = `${step}(${p})`;
        const node = chrome.button(STEP_WORD[step], () => {
          gate.cancel();
          clearTimers();
          fireAtm(step, p);
        }, { group, action: tag, ariaLabel: `${STEP_WORD[step]} (${tag})` });
        atmButtons.push({ node, tag, step, p });
      }
    });
  };

  const syncCodeHighlight = (): void => {
    for (const row of Array.from(code.children)) {
      if (!(row instanceof HTMLElement)) continue;
      const tag = row.dataset.action;
      row.dataset.hl = String(tag !== undefined && (baseAction(ctx.highlightedAction) === tag || baseAction(ctx.activeAction) === tag));
    }
  };

  const syncAtm = (): void => {
    springs.set("bal", Math.max(-12, Math.min(12, atm.balance)));
    const broken = atm.balance < 0;
    balanceText.textContent = `balance ${atm.balance}`;
    balanceText.setAttribute("class", broken ? "k-text k-text--bad" : "k-text");
    needle.setAttribute("class", broken ? "k-bad" : "k-solid");
    PROCS.forEach((p, i) => {
      const t = pcTexts[i];
      if (t !== undefined) t.textContent = `ATM ${p}: ${atm.pc[p]}`;
    });
    for (const b of atmButtons) b.node.disabled = !atmEnabled(atm, b.step, b.p);
    const plain = describeAtm({ balance: String(atm.balance), pc: `<<"${atm.pc[1]}", "${atm.pc[2]}">>` });
    chrome.say(broken ? `${plain} Both ATMs paid out, so the account is overdrawn and the rule NoOverdraft breaks.` : plain, broken ? "violated" : null);
    chrome.readout([
      ["balance", String(atm.balance)],
      ["pc", `<<"${atm.pc[1]}", "${atm.pc[2]}">>`],
    ]);
    markTagged(atmButtons, ctx);
    syncCodeHighlight();
  };

  function fireAtm(step: Step, p: Proc): boolean {
    if (!atmEnabled(atm, step, p)) return false;
    atm = atmApply(atm, step, p);
    syncAtm();
    ctx.onFireAction(`${step}(${p})`);
    return true;
  }

  const clearTimers = (): void => {
    for (const timer of timers) clearTimeout(timer);
    timers.clear();
  };

  /** Back to Init; `toStudio` also moves the studio there (Reset and replays, not spec swaps). */
  const resetAtm = (toStudio: boolean): void => {
    clearTimers();
    atm = initialAtm(atomic);
    syncAtm();
    if (toStudio) ctx.onFireAction("Init");
  };

  const runInterleave = (): void => {
    resetAtm(true);
    const script: ReadonlyArray<readonly [Step, Proc]> = atomic
      ? [["withdraw", 1], ["withdraw", 2]]
      : [["check", 1], ["check", 2], ["deduct", 1], ["deduct", 2]];
    script.forEach(([step, p], i) => {
      const timer = setTimeout(() => {
        timers.delete(timer);
        if (!fireAtm(step, p)) clearTimers();
      }, (i + 1) * STEP_PACE_MS);
      timers.add(timer);
    });
  };

  /** Mirror the studio's current graph state (trace stepping, graph clicks, new check results). */
  const followStudio = (): void => {
    const shown = studio.take(ctx);
    if (shown === null) return;
    const next = atmFromValues(shown.values, atomic);
    if (next === null) return;
    if (!sameAtm(next, atm)) {
      clearTimers();
      atm = next;
    }
    syncAtm();
  };

  const renderConform = (): void => {
    for (const { p, b } of presetButtons) b.setAttribute("aria-pressed", String(p === preset));
    commandLine.textContent = `$ ${preset.command}`;
    const run = replayTrace(preset.lines, cursor, preset.requireAllFields);
    log.replaceChildren(
      ...preset.lines.map((line, i) => {
        const verdict = run.verdicts[i];
        const word = verdict === undefined ? (i === cursor && run.exitCode === null ? "next" : "") : verdict.kind === "match" ? "matches" : verdict.kind === "diverged" ? "diverged" : "unreadable";
        const item = html(
          "li",
          {},
          html("span", { class: "toy-log-n" }, String(i + 1)),
          html("span", { class: "toy-log-v" }, word),
          html("span", { class: "toy-log-line" }, line),
        );
        item.dataset.tone = verdict === undefined ? (i === cursor && run.exitCode === null ? "cur" : "") : verdict.kind === "match" ? "ok" : "bad";
        return item;
      }),
    );
    const done = run.exitCode !== null;
    stepBtn.disabled = done;
    runBtn.disabled = done;
    const code = run.exitCode;
    verdictLine.replaceChildren(
      ...(code === null
        ? [html("span", {}, `Line ${cursor + 1} of ${preset.lines.length} is next. ${run.summary}`)]
        : [
            html("span", { class: `ui-tag ${code === 0 ? "ui-tag--pass" : "ui-tag--violated"}` }, code === 0 ? "Passed" : "Violated"),
            html("span", {}, `Exit ${code}, ${EXIT_NAME[code] ?? "error"}. ${run.summary}`),
          ]),
    );
  };

  renderPlusCal();
  buildAtmButtons();
  springs.set("bal", atm.balance, true);
  syncAtm();
  renderConform();
  followStudio();

  return {
    update: (next) => {
      const specChanged = next.spec !== undefined && next.spec !== ctx.spec;
      ctx = mergeCtx(ctx, next);
      if (specChanged) {
        atomic = usesAtomicWithdraw(ctx.spec);
        renderPlusCal();
        buildAtmButtons();
        resetAtm(false);
      }
      followStudio();
      gate.poll(ctx);
      markTagged(atmButtons, ctx);
      syncCodeHighlight();
    },
    destroy: () => {
      gate.cancel();
      clearTimers();
      for (const off of listeners.splice(0)) off();
      springs.destroy();
      chrome.destroy();
    },
  };
};

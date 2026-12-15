/**
 * Chapter 3 toy: a transfer between two vaults. Checking (left) and savings
 * (right) are safes with a door dial and a stack of $20 bars; between them a
 * pneumatic tube carries the $40 that is on its way. Under the safes an
 * auditor's tape adds checking + savings after every step. When the sum is
 * not 100 the tape's total turns red and the sentence says the rule broke.
 *
 * Buttons follow the spec on screen: the starter has two steps (debit, then
 * credit), the fix moves the money in one. Primary: "Move $40 to savings".
 * DOM only inside the mount.
 */
import type { ToyController, ToyMountContext } from "../../../contracts.ts";
import { createSpringSet, r2, svg } from "../engine/motion.ts";
import { intValue } from "../engine/toyKit.ts";
import { createToyFrame } from "./frame.ts";

/** Short enough for the bank's steps to share one row on a phone; the name says it in full. */
const LABELS: Readonly<Record<string, readonly [label: string, name: string]>> = {
  DebitChecking: ["Take out", "Take out $40 from checking"],
  CreditSavings: ["Pay in", "Pay in $40 to savings"],
  TransferToSavings: ["Move over", "Move over $40 to savings in one step"],
  TransferBack: ["Move back", "Move back $40 to checking"],
};
const BAR = 20;
const SAFE_Y = 36;
const SAFE_H = 150;

/** Init of the chapter's spec (learn.test.ts pins it to the checker's first state). */
export const BANK_INITIAL: Readonly<Record<string, string>> = { checking: "100", savings: "0", inFlight: "0" };

export const describeBankVault = (values: Readonly<Record<string, string>>): string => {
  const c = intValue(values, "checking");
  const s = intValue(values, "savings");
  const f = intValue(values, "inFlight");
  const where = `Checking has $${c} and savings has $${s}${f > 0 ? `, and $${f} is in the tube` : ""}.`;
  return c + s === 100 ? `${where} The auditor counts $100.` : `${where} The auditor counts $${c + s}, not $100.`;
};

export const labelBankVault = (values: Readonly<Record<string, string>>): string =>
  `${values.checking ?? "?"} | ${values.savings ?? "?"}${intValue(values, "inFlight") > 0 ? ` +${values.inFlight}` : ""}`;

/** The steps that move the money with the spec on screen. */
const moveScript = (actions: ReadonlyArray<string>): ReadonlyArray<string> =>
  actions.includes("DebitChecking") ? ["DebitChecking", "CreditSavings"].filter((tag) => actions.includes(tag)) : actions.filter((tag) => tag === "TransferToSavings");

export const mountBankVaultToy = (host: HTMLElement, initial: ToyMountContext): ToyController => {
  let ctx = initial;
  let renderedActions = "";
  let script: ReadonlyArray<string> = [];
  const frame = createToyFrame(host, ctx, {
    viewBox: "19 12 342 235",
    stageLabel: "Two safes, checking and savings, joined by a tube that carries money between them, and an auditor's tape that adds up both safes.",
    readoutVars: ["checking", "savings", "inFlight"],
    initialValues: BANK_INITIAL,
  });
  const stage = frame.stage;

  const safe = (x: number, name: string) => {
    stage.append(
      svg("rect", { class: "k-body", x, y: SAFE_Y, width: 120, height: SAFE_H }),
      svg("rect", { class: "k-line", x: x + 8, y: SAFE_Y + 8, width: 104, height: SAFE_H - 16 }),
      svg("circle", { class: "k-body", cx: x + 96, cy: SAFE_Y + 30, r: 9 }),
      svg("path", { class: "k-thin", d: `M ${x + 96} ${SAFE_Y + 21} V ${SAFE_Y + 26} M ${x + 87} ${SAFE_Y + 30} H ${x + 92}` }),
      svg("text", { class: "k-text k-text--muted", x: x + 60, y: SAFE_Y - 10, "text-anchor": "middle" }, name),
    );
    const bars = svg("g", {});
    const amount = svg("text", { class: "k-text", x: x + 22, y: SAFE_Y + 36 }, "$0");
    stage.append(bars, amount);
    return { x, bars, amount };
  };
  const checking = safe(20, "checking");
  const savings = safe(240, "savings");

  // Tube between the safes and the capsule that rides in it.
  stage.append(svg("path", { class: "k-line", d: "M 140 96 H 240 M 140 116 H 240" }));
  const capsule = svg("g", { transform: "translate(150 106)" }, svg("rect", { class: "k-solid", x: -18, y: -7, width: 36, height: 14 }), svg("text", { class: "k-text k-text--on-ink", y: 5, "text-anchor": "middle", style: "font-size:12px" }, "$40"));
  stage.append(capsule);

  // Auditor's tape.
  stage.append(svg("rect", { class: "k-body", x: 20, y: 206, width: 340, height: 40 }));
  const tape = svg("text", { class: "k-text", x: 36, y: 232 }, "100 + 0 = 100");
  stage.append(tape);

  frame.primary("Move $40 to savings", []);
  const steps = frame.chrome.group("Bank");
  frame.reset();

  const drawBars = (group: SVGGElement, x: number, dollars: number): void => {
    group.replaceChildren();
    const count = Math.max(0, Math.round(dollars / BAR));
    for (let i = 0; i < count; i += 1) {
      group.append(svg("rect", { class: "k-solid", x: x + 22, y: SAFE_Y + SAFE_H - 22 - i * 16, width: 76, height: 10 }));
    }
  };

  const springs = createSpringSet((get) => {
    const t = get("flight");
    capsule.setAttribute("transform", `translate(${r2(160 + t * 60)} 106)`);
    capsule.style.display = get("capsule") > 0.5 ? "" : "none";
  });

  const render = (): void => {
    // Buttons mirror the actions of the spec on screen (starter vs fixed).
    const actions = ctx.spec.lines.filter((line) => line.role === "action_header" && line.actionTag !== undefined).map((line) => line.actionTag ?? "");
    const key = actions.join(",");
    if (key !== renderedActions) {
      renderedActions = key;
      frame.removeActions();
      for (const action of actions) {
        const [label, name] = LABELS[action] ?? [action, action];
        frame.action(action, label, steps, name);
      }
      script = moveScript(actions);
      frame.primary("Move $40 to savings", script);
    }
    frame.sync(ctx);
    const values = frame.values();
    const c = intValue(values, "checking");
    const s = intValue(values, "savings");
    const f = intValue(values, "inFlight");
    drawBars(checking.bars, checking.x, c);
    drawBars(savings.bars, savings.x, s);
    checking.amount.textContent = `$${c}`;
    savings.amount.textContent = `$${s}`;
    springs.set("capsule", f > 0 ? 1 : 0);
    springs.set("flight", f > 0 ? 0.5 : 0);
    const broken = c + s !== 100;
    tape.textContent = `${c} + ${s} = ${c + s}${broken ? ", not 100" : ""}`;
    tape.setAttribute("class", broken ? "k-text k-text--bad" : "k-text");
    frame.say(describeBankVault(values), broken ? "violated" : null);
  };

  springs.set("capsule", 0, true);
  springs.set("flight", 0, true);
  render();

  return {
    update: (next) => {
      ctx = { ...ctx, ...next };
      render();
    },
    destroy: () => {
      springs.destroy();
      frame.destroy();
    },
  };
};

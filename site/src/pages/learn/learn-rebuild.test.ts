/**
 * Gates for the Learn rebuild (the curriculum gates stay in engine/learn.test.ts
 * and toys/ch05to08.test.ts, unchanged):
 *  - the page and what it draws import without touching the DOM (the Worker imports every page);
 *  - each example's first frame (firstFrames.gen.ts) is current, and Check sits in its lead row;
 *  - the state graph is one tab stop, arrow keys move it, Enter selects, and it
 *    says in words how many situations there are and which one breaks the rule;
 *  - every toy mounts, takes clicks before and after the checker, follows a
 *    spec swap and destroys without leaving a listener, timer or frame behind;
 *  - each toy's starting picture equals the checker's Init, its primary script
 *    reproduces the checker's counterexample, and its words cover every real
 *    situation of both specs;
 *  - the evidence for keeping the Ch 2 toy instead of the oversell figure.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import type { LearnChapterDef, ToyMountContext, WasmCheckRequest, WasmCheckResult } from "../../contracts.ts";

// ---------------------------------------------------------------------------
// Real wasm (same driver as engine/learn.test.ts, plus PlusCal translation).
// ---------------------------------------------------------------------------

interface WasmExports {
  readonly memory: WebAssembly.Memory;
  readonly wasm_alloc: (len: number) => number;
  readonly wasm_free: (ptr: number, len: number) => void;
  readonly wasm_check: (tla: number, tlaLen: number, cfg: number, cfgLen: number, flags: number) => number;
  readonly wasm_result_len: () => number;
  readonly wasm_pcal_translate: (src: number, len: number) => number;
}

let wasm: WasmExports;
const encoder = new TextEncoder();
const decoder = new TextDecoder();
const put = (bytes: Uint8Array): number => {
  if (bytes.length === 0) return 0;
  const ptr = wasm.wasm_alloc(bytes.length);
  new Uint8Array(wasm.memory.buffer, ptr, bytes.length).set(bytes);
  return ptr;
};
const take = (ptr: number): string => {
  const len = wasm.wasm_result_len();
  const text = decoder.decode(new Uint8Array(wasm.memory.buffer, ptr, len).slice());
  wasm.wasm_free(ptr, len);
  return text;
};
const check = (req: WasmCheckRequest): WasmCheckResult => {
  let source = req.tla;
  if (/--(?:fair\s+)?algorithm\b/.test(source)) {
    const bytes = encoder.encode(source);
    const ptr = put(bytes);
    source = take(wasm.wasm_pcal_translate(ptr, bytes.length));
    wasm.wasm_free(ptr, bytes.length);
  }
  const tla = encoder.encode(source);
  const cfg = encoder.encode(req.cfg);
  const tlaPtr = put(tla);
  const cfgPtr = put(cfg);
  const text = take(wasm.wasm_check(tlaPtr, tla.length, cfgPtr, cfg.length, (req.deadlock ? 0 : 4) | 32));
  if (tlaPtr !== 0) wasm.wasm_free(tlaPtr, tla.length);
  if (cfgPtr !== 0) wasm.wasm_free(cfgPtr, cfg.length);
  return { ...(JSON.parse(text) as Omit<WasmCheckResult, "elapsed_ms">), elapsed_ms: 0 };
};

let CHAPTERS: ReadonlyArray<LearnChapterDef>;
let specTla: (spec: LearnChapterDef["starterSpec"]) => string;
const results = new Map<string, { readonly starter: WasmCheckResult; readonly fixed: WasmCheckResult }>();

beforeAll(async () => {
  // The page and what it draws must import without touching the DOM (the Worker imports every page).
  const trap = (name: string): PropertyDescriptor => ({
    configurable: true,
    get: () => {
      throw new Error(`module scope touched ${name}`);
    },
  });
  const globals = globalThis as Record<string, unknown>;
  Object.defineProperty(globalThis, "window", trap("window"));
  Object.defineProperty(globalThis, "document", trap("document"));
  try {
    await import("./page.ts");
    await import("./chapter.ts");
    await import("./content.ts");
    await import("../../components/BilingualSpec.ts");
    await import("./copy.ts");
    CHAPTERS = (await import("./chapters/index.ts")).LEARN_CHAPTERS;
    specTla = (await import("./engine/spec.ts")).specTla;
  } finally {
    delete globals.window;
    delete globals.document;
  }
  const bytes = readFileSync(join(import.meta.dir, "../../../public/tiger-tla.wasm"));
  const { instance } = await WebAssembly.instantiate(bytes, {});
  wasm = instance.exports as unknown as WasmExports;
  for (const chapter of CHAPTERS) {
    const run = (spec: LearnChapterDef["starterSpec"]): WasmCheckResult =>
      check({ tla: specTla(spec), cfg: chapter.challenge.solutionCfg ?? spec.cfg, deadlock: spec.checkOptions.deadlock, graph: true });
    results.set(chapter.slug, { starter: run(chapter.starterSpec), fixed: run(chapter.fixedSpec) });
  }
});

const resultOf = (slug: string, kind: "starter" | "fixed"): WasmCheckResult => {
  const entry = results.get(slug);
  if (entry === undefined) throw new Error(`no result for ${slug}`);
  return entry[kind];
};

describe("the examples' first frames and Check", () => {
  test("each example's first frame (firstFrames.gen.ts) is what the toy renders now", async () => {
    const { renderFirstFrames, firstFramesSource, GEN_PATH } = await import("./testing/genFirstFrames.ts");
    const current = readFileSync(GEN_PATH, "utf8");
    expect(firstFramesSource(await renderFirstFrames()), "run: bun src/pages/learn/testing/genFirstFrames.ts").toBe(current);
  });

  test("Check sits in the example, named after what the checker looks for", async () => {
    const { checkLabel } = await import("./copy.ts");
    const { TOY_FIRST_FRAMES } = await import("./firstFrames.gen.ts");
    const labels = Object.fromEntries(CHAPTERS.map((chapter) => [chapter.slug, checkLabel(chapter)]));
    expect(labels).toEqual({
      "01-states": "Find every state",
      "02-nondeterminism": "Check the rule",
      "03-invariants": "Check the rule",
      "04-sets-functions": "Check the rule",
      "05-deadlock": "Check for deadlock",
      "06-liveness": "Check the rule",
      "07-protocols": "Check the rule",
      "08-closing-the-loop": "Check the rule",
    });
    for (const chapter of CHAPTERS) {
      const frame = TOY_FIRST_FRAMES[chapter.slug] ?? "";
      const lead = /<div class="toy-lead"[^>]*>(.*?)<\/div>/.exec(frame)?.[1] ?? "";
      const labelsInLead = [...lead.matchAll(/<button[^>]*>([^<]*)<\/button>/g)].map((match) => match[1]);
      // The one solid button first, then Check, then Reset: nothing else in the lead row.
      expect(labelsInLead.length, `${chapter.slug}: ${labelsInLead.join(" / ")}`).toBe(3);
      expect(labelsInLead[1], chapter.slug).toBe(checkLabel(chapter));
      expect(labelsInLead[2], chapter.slug).toMatch(/^Reset/);
      expect((frame.match(/ui-btn--solid/g) ?? []).length, `${chapter.slug}: one solid button`).toBe(1);
    }
  });

});

describe("widgets (fake DOM)", () => {
  let dom: import("./testing/fakeDom.ts").FakeDom;

  beforeAll(async () => {
    dom = (await import("./testing/fakeDom.ts")).installFakeDom();
  });
  afterAll(() => {
    dom.uninstall();
  });

  test("the state graph is one tab stop, moves with arrow keys, selects with Enter and says it in words", async () => {
    const { mountStateGraph } = await import("./engine/graph.ts");
    const { initialWalk } = await import("./engine/trace.ts");
    const { TOYS } = await import("./toys/registry.ts");
    const result = resultOf("02-nondeterminism", "starter");
    const walkSteps = initialWalk(result);
    const violatedState = walkSteps[walkSteps.length - 1]?.state ?? null;
    const selected: Array<number> = [];
    const host = dom.document.createElement("div");
    const graph = mountStateGraph(host as unknown as HTMLElement, {
      result,
      walk: walkSteps,
      cursor: walkSteps.length - 1,
      highlightedAction: null,
      violatedState,
      describe: TOYS["02-nondeterminism"].describe,
      label: TOYS["02-nondeterminism"].label,
      onSelectState: (state) => selected.push(state),
      onHoverAction: () => undefined,
    });
    const nodes = host.querySelectorAll(".lg-node");
    expect(nodes.length).toBe(9);
    const stops = (): ReadonlyArray<typeof nodes[number]> => nodes.filter((node) => node.getAttribute("tabindex") === "0");
    expect(stops().length).toBe(1);
    expect(stops()[0]?.dataset.state).toBe(String(violatedState));
    expect(host.querySelector(".lg-summary")?.textContent).toBe("9 states, 1 breaks the rule.");
    expect(host.querySelector(".lg-svg")?.getAttribute("role")).toBe("listbox");
    expect(nodes.every((node) => node.getAttribute("role") === "option" && (node.getAttribute("aria-label") ?? "").startsWith("State "))).toBe(true);
    const list = host.querySelectorAll("li");
    expect(list.length).toBe(9);
    expect(list.filter((item) => item.textContent.includes("This one breaks the rule.")).length).toBe(1);
    // Arrow Up from the broken situation moves the one tab stop and focus to the row above.
    const start = stops()[0];
    if (start === undefined) throw new Error("no tab stop");
    dom.dispatch(start, "keydown", { key: "ArrowUp" });
    expect(stops().length).toBe(1);
    expect(stops()[0]).not.toBe(start);
    expect(dom.document.activeElement).toBe(stops()[0] ?? null);
    // The focused node shows a keyboard ring (data-ring draws the 2px --focus rect) and carries the name a
    // screen reader speaks on arrival. Only that one node has the ring.
    const rung = (): ReadonlyArray<typeof nodes[number]> => nodes.filter((node) => node.getAttribute("data-ring") === "true");
    const focused = stops()[0];
    if (focused === undefined) throw new Error("no focused node");
    expect(rung()).toEqual([focused]);
    expect(focused.getAttribute("role")).toBe("option");
    expect(focused.getAttribute("aria-label") ?? "").toMatch(/^State \d+/);
    expect(focused.id).not.toBe("");
    // Real focus is on the option (roving tabindex), so its own name is what a screen reader reads.
    expect(host.querySelector(".lg-svg")?.getAttribute("aria-activedescendant") ?? null).toBeNull();
    expect(focused.querySelector(".lg-ring")).not.toBeNull();
    // Focus leaving the node takes the ring with it; a mouse click never draws one.
    dom.dispatch(focused, "focusout");
    expect(rung().length).toBe(0);
    dom.dispatch(focused, "click");
    expect(rung().length).toBe(0);
    dom.dispatch(focused, "keydown", { key: "ArrowDown" });
    expect(rung().length).toBe(1);
    dom.dispatch(stops()[0] ?? start, "keydown", { key: "Home" });
    expect(stops()[0]?.dataset.state).toBe(String(result.graph?.init_indices[0]));
    dom.dispatch(stops()[0] ?? start, "keydown", { key: "Enter" });
    expect(selected).toEqual([Number(focused.dataset.state), result.graph?.init_indices[0] ?? -1]); // the click, then Enter
    graph.destroy();
    expect(host.childNodes.length).toBe(0);
    expect(dom.leaks()).toEqual({ listeners: 0, timers: 0, frames: 0 });
  });

  test("every toy mounts, takes every click before and after the checker, follows the fix and leaves nothing behind", async () => {
    const { TOYS } = await import("./toys/registry.ts");
    for (const chapter of CHAPTERS) {
      const result = resultOf(chapter.slug, "starter");
      const fired: Array<string> = [];
      const ctx: ToyMountContext = {
        spec: chapter.starterSpec,
        wasmResult: null,
        activeStep: -1,
        activeAction: null,
        highlightedAction: null,
        onFireAction: (tag) => fired.push(tag),
        onHoverAction: () => undefined,
        onSelectStep: () => undefined,
      };
      const host = dom.document.createElement("div");
      const toy = TOYS[chapter.slug].mount(host as unknown as HTMLElement, ctx);
      const buttons = (): ReadonlyArray<import("./testing/fakeDom.ts").FakeElement> => host.querySelectorAll("button");
      expect(host.querySelectorAll(".ui-btn--solid").length, `${chapter.slug}: one primary action`).toBe(1);
      for (const button of buttons()) dom.click(button);
      toy.update({ wasmResult: result, activeStep: result.graph?.init_indices[0] ?? 0 });
      dom.runFrames();
      for (const button of buttons()) dom.click(button);
      for (const button of buttons()) dom.dispatch(button, "pointerover");
      toy.update({ spec: chapter.fixedSpec, wasmResult: resultOf(chapter.slug, "fixed"), activeStep: resultOf(chapter.slug, "fixed").graph?.init_indices[0] ?? 0 });
      dom.runFrames();
      expect(fired.length, `${chapter.slug}: the buttons fire spec steps`).toBeGreaterThan(0);
      toy.destroy();
      expect(host.childNodes.length, `${chapter.slug}: host emptied`).toBe(0);
      expect(dom.leaks(), `${chapter.slug}: leaks`).toEqual({ listeners: 0, timers: 0, frames: 0 });
    }
  });
});

// ---------------------------------------------------------------------------
// Toy words, starting pictures and scripts against the real checker
// ---------------------------------------------------------------------------

describe("toys against the real checker", () => {
  test("each toy's starting picture is the checker's Init (Ch 1–4 draw it before the checker runs)", async () => {
    const { parseStateText } = await import("./engine/spec.ts");
    const { TRAFFIC_INITIAL } = await import("./toys/ch01-traffic-light.ts");
    const { LAST_TICKET_INITIAL } = await import("./toys/ch02-last-ticket.ts");
    const { BANK_INITIAL } = await import("./toys/ch03-bank-vault.ts");
    const { LOCK_INITIAL } = await import("./toys/ch04-lock-service.ts");
    const pinned: ReadonlyArray<readonly [string, Readonly<Record<string, string>>]> = [
      ["01-states", TRAFFIC_INITIAL],
      ["02-nondeterminism", LAST_TICKET_INITIAL],
      ["03-invariants", BANK_INITIAL],
      ["04-sets-functions", LOCK_INITIAL],
    ];
    for (const [slug, initial] of pinned) {
      const result = resultOf(slug, "starter");
      const init = parseStateText(result.states_text?.[result.graph?.init_indices[0] ?? -1] ?? "");
      expect(initial, slug).toEqual(init);
    }
  });

  test("the primary scripts of Ch 2 and Ch 4 replay the checker's counterexample", async () => {
    const { findEdge, initialWalk } = await import("./engine/trace.ts");
    const { LAST_TICKET_RACE } = await import("./toys/ch02-last-ticket.ts");
    const { LOCK_RACE } = await import("./toys/ch04-lock-service.ts");
    for (const [slug, script] of [["02-nondeterminism", LAST_TICKET_RACE], ["04-sets-functions", LOCK_RACE]] as const) {
      const result = resultOf(slug, "starter");
      let state = result.graph?.init_indices[0] ?? -1;
      for (const tag of script) {
        const edge = findEdge(result, state, tag);
        expect(edge, `${slug}: ${tag} is enabled`).not.toBeNull();
        state = edge?.to ?? -1;
      }
      const counterexample = initialWalk(result);
      expect(state, slug).toBe(counterexample[counterexample.length - 1]?.state ?? -2);
    }
  });

  test("every toy can describe and label every real situation of both specs", async () => {
    const { parseStateText } = await import("./engine/spec.ts");
    const { TOYS } = await import("./toys/registry.ts");
    for (const chapter of CHAPTERS) {
      for (const kind of ["starter", "fixed"] as const) {
        for (const text of resultOf(chapter.slug, kind).states_text ?? []) {
          const values = parseStateText(text);
          const sentence = TOYS[chapter.slug].describe(values);
          const label = TOYS[chapter.slug].label(values);
          for (const words of [sentence, label]) {
            expect(words.length, `${chapter.slug} ${kind}: ${text}`).toBeGreaterThan(0);
            expect(/\?|undefined|NaN/.test(words), `${chapter.slug} ${kind}: "${words}" for ${text}`).toBe(false);
          }
          expect(label.length, `${chapter.slug}: label "${label}" is short`).toBeLessThanOrEqual(24);
        }
      }
    }
  });
});

// ---------------------------------------------------------------------------
// Ch 2 and the oversell figure: why the toy stays
// ---------------------------------------------------------------------------

describe("Ch 2 vs the oversell figure", () => {
  /** The closest adapter: LastTicket's variables mapped onto the figure's (stock, step, seen, charged). */
  const toOversell = (values: Readonly<Record<string, string>>): Readonly<Record<string, string>> => {
    const unq = (value: string | undefined): string => (value ?? "").replace(/^"|"$/g, "");
    const step = (status: string): string => ({ browsing: "browsing", buying: "read", done: "paid" })[status] ?? status;
    const buyers = ["alice", "bob"] as const;
    return {
      stock: values.tickets ?? "",
      step: `[alice |-> "${step(unq(values.alice))}", bob |-> "${step(unq(values.bob))}"]`,
      // A buyer can only reach "buying" while one ticket is left, so what they saw is always 1.
      seen: `[alice |-> ${unq(values.alice) === "browsing" ? 0 : 1}, bob |-> ${unq(values.bob) === "browsing" ? 0 : 1}]`,
      charged: `{${buyers.filter((buyer) => unq(values[buyer]) === "done").map((buyer) => `"${buyer}"`).join(", ")}}`,
    };
  };

  test("the chapter's broken situation (tickets = -1) has no picture on the figure", async () => {
    const { FIGURE } = await import("../../figures/oversell/model.ts");
    const { parseStateText } = await import("./engine/spec.ts");
    const states = (resultOf("02-nondeterminism", "starter").states_text ?? []).map(parseStateText);
    const failures = states.filter((values) => {
      try {
        FIGURE.read(toOversell(values));
        return false;
      } catch (error) {
        return error instanceof Error;
      }
    });
    // The figure's counter holds one item (stock 0 or 1) and never goes below 0: the oversell spec
    // writes back a stale read (a lost update), the chapter's spec decrements the live count to -1.
    expect(failures.map((values) => values.tickets)).toContain("-1");
  });
});

// ---------------------------------------------------------------------------
// LEARN.md rule 7: the challenge checks judge the goal, not the author's answer
// ---------------------------------------------------------------------------

describe("challenge checks judge the goal (real checker)", () => {
  const chapterOf = (slug: string): LearnChapterDef => {
    const found = CHAPTERS.find((chapter) => chapter.slug === slug);
    if (found === undefined) throw new Error(`no chapter ${slug}`);
    return found;
  };
  const swap = (text: string, from: string, to: string): string => {
    expect(text.includes(from), `fixture anchor: ${from}`).toBe(true);
    return text.replace(from, to);
  };
  const judge = (slug: string, tla: string, label: string): { readonly passed: boolean; readonly feedback: string; readonly status: string; readonly distinct: number } => {
    const chapter = chapterOf(slug);
    const cfg = chapter.challenge.solutionCfg ?? chapter.starterSpec.cfg;
    const result = check({ tla, cfg, deadlock: chapter.starterSpec.checkOptions.deadlock, graph: true });
    const verdict = chapter.challenge.verify(result, tla, cfg);
    // The checker output each case rests on, for the record.
    console.log(`[verify] ${slug} ${label}: ${result.status}, ${result.distinct ?? "?"} states -> ${verdict.passed ? "PASSED" : "refused"}: ${verdict.feedback}`);
    return { ...verdict, status: result.status, distinct: result.distinct ?? -1 };
  };

  test("every chapter: the starter is refused, the supplied solution passes", () => {
    for (const chapter of CHAPTERS) {
      expect(judge(chapter.slug, specTla(chapter.starterSpec), "starter").passed, chapter.slug).toBe(false);
      expect(judge(chapter.slug, chapter.challenge.solutionTla, "solution").passed, chapter.slug).toBe(true);
    }
  });

  test("ch 5: lower-first, higher-first and the extra-condition fix all pass; a half fix is refused in words", () => {
    const fixed = chapter05Fixed();
    const lower = judge("05-deadlock", fixed, "lower-numbered probe first");
    expect(lower).toMatchObject({ passed: true, status: "ok", distinct: 12 });
    const higher = judge(
      "05-deadlock",
      swap(swap(fixed, "First(s) == IF s < (s + 1) % 3 THEN s ELSE (s + 1) % 3", "First(s) == IF s < (s + 1) % 3 THEN (s + 1) % 3 ELSE s"), "Second(s) == IF s < (s + 1) % 3 THEN (s + 1) % 3 ELSE s", "Second(s) == IF s < (s + 1) % 3 THEN s ELSE (s + 1) % 3"),
      "higher-numbered probe first",
    );
    expect(higher).toMatchObject({ passed: true, status: "ok" });
    const extra = judge("05-deadlock", swap(specTla(chapterOf("05-deadlock").starterSpec), "  /\\ probe[First(s)] = Free\n", "  /\\ probe[First(s)] = Free\n  /\\ probe[Second(s)] = Free\n"), "both probes free before taking the first");
    expect(extra).toMatchObject({ passed: true, status: "ok", distinct: 13 });
    const half = judge("05-deadlock", swap(specTla(chapterOf("05-deadlock").starterSpec), "First(s) == s", "First(s) == IF s < (s + 1) % 3 THEN s ELSE (s + 1) % 3"), "only First changed");
    expect(half.passed).toBe(false);
    expect(half.feedback).toContain("engineer 2");
  });

  test("ch 3: a rule that counts the money in flight, or a looser total, is refused in words", () => {
    const starter = specTla(chapterOf("03-invariants").starterSpec);
    const inFlight = judge("03-invariants", swap(starter, "TotalConserved == checking + savings = 100", "TotalConserved == checking + savings + inFlight = 100"), "rule counts inFlight");
    expect(inFlight).toMatchObject({ passed: false, status: "ok" });
    expect(inFlight.feedback).toContain("different promise");
    const looser = judge("03-invariants", swap(starter, "TotalConserved == checking + savings = 100", "TotalConserved == checking + savings <= 100"), "rule loosened to <=");
    expect(looser).toMatchObject({ passed: false, status: "ok" });
    expect(looser.feedback).toContain("neither account");
  });

  test("ch 7 and ch 8: another correct fix passes, a fix that removes the fault or the payout is refused", () => {
    const tpc = specTla(chapterOf("07-protocols").starterSpec);
    expect(judge("07-protocols", swap(tpc, "prepared # {}", "RMs \\subseteq prepared"), "RMs \\subseteq prepared").passed).toBe(true);
    const noCrash = judge("07-protocols", tpc.replace(/CrashAbort\(r\) ==\n {2}\/\\ rmState\[r\] = "working"/, 'CrashAbort(r) ==\n  /\\ FALSE\n  /\\ rmState[r] = "working"'), "CrashAbort switched off");
    expect(noCrash.passed).toBe(false);
    const atm = specTla(chapterOf("08-closing-the-loop").starterSpec);
    const recheck = judge("08-closing-the-loop", swap(atm, "deduct: balance := balance - amt;", "deduct: if (balance >= amt) balance := balance - amt;"), "re-check at deduct");
    expect(recheck).toMatchObject({ passed: true, status: "ok" });
    expect(recheck.distinct).not.toBe(4);
  });

  const chapter05Fixed = (): string => chapterOf("05-deadlock").challenge.solutionTla;
});

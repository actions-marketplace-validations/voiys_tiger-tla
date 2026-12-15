/**
 * Chapter 1 — States & Transitions (TrafficLight). DOM-free at module scope:
 * the Edge Worker imports this through LEARN_CHAPTERS.
 */
import type { LearnChapterDef } from "../../../contracts.ts";
import { defineSpec, specTla, unquote, type SpecHead, type SpecRow } from "../engine/spec.ts";
import { allStates, allTransitions, checkerSummary, hasCompleteGraph, reachableStates, verdict } from "../engine/verify.ts";

const r = String.raw;
const CFG = "INIT Init\nNEXT Next\n";

const head = (id: string, title: string, summary: string): SpecHead => ({
  id,
  moduleName: "TrafficLight",
  title,
  summary,
  cfg: CFG,
  checkOptions: { deadlock: true },
});

const rows = (line9: SpecRow): ReadonlyArray<SpecRow> => [
  ["header", r`---- MODULE TrafficLight ----`, r`This file is called TrafficLight.`],
  ["comment", r`\* A single road signal should cycle green -> yellow -> red -> green.`, r`Note: one traffic light. It should go green, yellow, red, then green again.`],
  ["variables", r`VARIABLES light`, r`One thing can change: light.`, { vars: ["light"] }],
  ["blank", "", ""],
  ["init", r`Init ==`, r`At the start:`, { action: "Init", vars: ["light"] }],
  ["init", r`  light = "green"`, r`  The light is green.`, { action: "Init", vars: ["light"] }],
  ["blank", "", ""],
  ["action_header", r`Next ==`, r`In one step:`, { action: "Next" }],
  line9,
  ["update", r`  ELSE IF light = "yellow" THEN light' = "red"`, r`  If not, and the light is yellow, it turns red.`, { action: "Next", vars: ["light"] }],
  ["update", r`  ELSE light' = "green"`, r`  Otherwise it turns green.`, { action: "Next", vars: ["light"] }],
  ["footer", r`====`, r`End of the file.`],
];

const starterSpec = defineSpec(
  head("ch01-traffic-light-starter", "TrafficLight.tla", "A traffic light whose step from green goes straight to red."),
  rows(["update", r`  IF light = "green" THEN light' = "red"`, r`  If the light is green, it turns red.`, { action: "Next", vars: ["light"] }]),
);

const fixedSpec = defineSpec(
  head("ch01-traffic-light-fixed", "TrafficLight.tla (fixed)", "Green, then yellow, then red, then green again."),
  rows(["update", r`  IF light = "green" THEN light' = "yellow"`, r`  If the light is green, it turns yellow.`, { action: "Next", vars: ["light"] }]),
);

export const CHAPTER_01: LearnChapterDef = {
  index: 1,
  slug: "01-states",
  title: "States and steps",
  subtitle: "Write down what can change, how it starts and what one step does.",
  description: "Write a traffic light in TLA+ as states and steps, then let the checker find the step that skips yellow.",
  estimatedMinutes: 12,
  toyName: "A traffic light that skips yellow",
  prerequisites: [],
  conceptsIntroduced: [
    "VARIABLES names the things that can change",
    "Init says how they start",
    "Next says what one step may do",
    "light' is the value after the step",
    "IF / THEN / ELSE picks between cases",
  ],
  directAnswerLead:
    "A traffic light has three lamps: green, yellow and red. In this example the step that leaves green goes straight to red, so yellow never lights.",
  narrativeSections: [
    {
      heading: "What is on this page",
      paragraphs: [
        "The example on this page is written in TLA+, a small language for saying what each part of a system may do in one step. It opens already filled in. You do not paste your own code into it. You describe the part you want to check, here a traffic light, in 12 lines. The timers and the wiring are left out, because the only question is which color follows which.",
        "A file like this is called a spec: a short file that lists the steps and the rules. A checker called ttla reads it and follows every step the spec allows. It runs in this page, so there is nothing to install.",
        "Every line of the spec has a plain English version. Read those first.",
      ],
    },
    {
      heading: "A state is one snapshot",
      paragraphs: [
        "Line 3, `VARIABLES light`, names the things that can change. Here there is one: `light`.",
        "A snapshot of every value at one moment is called a state. With one value, a state is the color of the light: green, yellow or red.",
        "`Init` says how things start. Lines 5 and 6 say the light starts green.",
      ],
    },
    {
      heading: "Next describes one step",
      paragraphs: [
        "`Next` says what one step may do: given the color now, what the color is after the step. Plain `light` is the color now. `light'` with a mark after it (say \"light prime\") is the color after the step.",
        "So line 9 reads: if the light is green now, it is red after the step. `IF`, `THEN` and `ELSE` pick between cases, the way `if` and `else` do in code you have written.",
      ],
      callout: {
        kind: "pitfall",
        text: "`light' = \"red\"` does not store a value the way `=` does in Python or JavaScript. It states a fact about the next state: after this step, `light` equals `\"red\"`. In TLA+, `=` always means equals.",
      },
    },
    {
      heading: "Check it and count the states",
      paragraphs: [
        "Press Check. The checker starts from `Init` and follows `Next` until no new state turns up. It reports no error, and 2 states.",
        "A light with three lamps should have 3. The checker never reached yellow, because line 9 sends green straight to red. Line 10, the only line about a yellow light, never gets used.",
        "No error does not mean the light is right. You have not given the checker a rule to test yet, so all it can do is report what it reached. Rules start in chapter 2.",
      ],
      callout: { kind: "tip", text: "Step through the example one step at a time and watch which lamps come on." },
    },
  ],
  prediction: {
    prompt: "The light starts green. After one step, which lamp is on?",
    options: [
      { id: "yellow", label: "Yellow", correct: false, explanation: "That is what a real light does, but it is not what this spec says. Line 9 says green is followed by red." },
      { id: "red", label: "Red", correct: true, explanation: "Line 9 says that when the light is green, it is red after the step. Yellow is skipped, and that is the bug in this chapter." },
      { id: "green", label: "Green", correct: false, explanation: "Line 9 applies when the light is green, and it says the light is red after the step. So the color changes." },
    ],
  },
  starterSpec,
  fixedSpec,
  challenge: {
    goal: "Make the light go green, yellow, red and back to green, so the checker reaches all 3 colors.",
    hint: "One line says what follows green. Look at line 9.",
    solutionTla: specTla(fixedSpec),
    solutionCfg: CFG,
    verify: (res) => {
      const states = allStates(res);
      const light = (index: number | undefined): string => (index === undefined ? "" : unquote(states[index]?.light));
      const init = res.graph?.init_indices ?? [];
      const reach = reachableStates(res);
      const colors = new Set([...reach].map((index) => light(index)));
      const steps = new Set(allTransitions(res).filter(([from]) => reach.has(from)).map(([from, to]) => `${light(from)} → ${light(to)}`));
      const cycle = ["green → yellow", "yellow → red", "red → green"];
      return verdict(
        [
          !hasCompleteGraph(res) && checkerSummary(res),
          (init.length !== 1 || light(init[0]) !== "green") && "The light has to start green, and only green. Look at Init.",
          (reach.size !== 3 || colors.size !== 3 || !["green", "yellow", "red"].every((color) => colors.has(color))) &&
            `The checker should reach green, yellow and red, and nothing else. It reached ${reach.size} state${reach.size === 1 ? "" : "s"}: ${[...colors].join(", ") || "none"}.`,
          (steps.size !== 3 || !cycle.every((step) => steps.has(step))) &&
            `The steps should be green → yellow, yellow → red and red → green, and no others. The checker found: ${[...steps].join(", ") || "no steps"}.`,
        ],
        "The light now goes green → yellow → red → green, and the checker reaches all 3 colors.",
      );
    },
  },
  relatedPresetIds: ["traffic-light", "light-switch", "turnstile"],
  cliBridgeCommand: "ttla -workers auto TrafficLight.tla",
};

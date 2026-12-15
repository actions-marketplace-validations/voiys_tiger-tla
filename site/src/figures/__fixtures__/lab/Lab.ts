/**
 * The figure host lab: every way a page uses `FigureHost`, on one Effect UI page, for measuring on a Boat
 * until the pages that use it land (build.ts renders it as the Worker does and hydrates it as entry.ts does).
 * A fixture: never registered, never imported by the app.
 *   home        Fig 1 eager (its drawing provided here, as home does), Figs 2 and 3 near, home's caption on Fig 2
 *   docs        the oracle near, driven by the page's step and variant, with its FigureSteps list
 *   lesson      the ticket's drawing alone (plate: false), posed at the start, the page's run (live)
 *   playground  a figure that exists only after "Check" (load: "none", controls: false, a live run)
 *   "Remount"   takes every host out and puts it back: the mount writes the first frame itself
 */
import { Schema } from "effect";
import { Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { FigureHost, type FigureEvent } from "../../../components/ui/FigureHost.ts";
import { CARD, MODELS } from "../../oversell/model.ts";
import { ART } from "../../oversell/oversell.art.ts";
import { TRACES as OVERSELL } from "../../oversell/trace.gen.ts";
import { manifestOf, provideFigure } from "../../parts.ts";
import { FigureSteps } from "../../steps.ts";
import { TRACES as TICKET } from "../../ticket/trace.gen.ts";

provideFigure("oversell", { art: ART, card: CARD, models: MODELS });

const ORACLE_LAST = manifestOf("oracle").steps.default.length - 1;
const LESSON_RUN = { ...TICKET.buggy, id: "ticket.buggy-live" };
const PLAYGROUND_RUN = { ...OVERSELL.buggy, id: "oversell.buggy-live" };

const LabMessage = UiSchema.TaggedEnum({
  ReadiedOracle: {},
  MovedOracle: { step: Schema.Number },
  SwitchedOracle: { variant: Schema.Literals(["default", "fixed"]), step: Schema.Number },
  PickedStep: { step: Schema.Number },
  ToggledSteps: {},
  MovedLesson: { step: Schema.Number },
  LandedLesson: { step: Schema.Number },
  PressedCheck: {},
  PressedRemount: {},
});

export const Lab = Html.component({
  name: "FigureHostLab",
  model: Schema.Struct({
    step: Schema.Number,
    variant: Schema.Literals(["default", "fixed"]),
    open: Schema.Boolean,
    ready: Schema.Boolean,
    lessonStep: Schema.Number,
    lessonLanded: Schema.Number,
    checked: Schema.Boolean,
    shown: Schema.Boolean,
  }),
  message: LabMessage,
}).make({
  init: () => ({ step: ORACLE_LAST, variant: "default" as const, open: false, ready: false, lessonStep: 0, lessonLanded: 0, checked: false, shown: true }),
  update: {
    ReadiedOracle: ($) => ({ ...$.model, ready: true }),
    MovedOracle: ($, { step }) => ({ ...$.model, step }),
    SwitchedOracle: ($, { variant, step }) => ({ ...$.model, variant, step }),
    PickedStep: ($, { step }) => ({ ...$.model, step }),
    ToggledSteps: ($) => ({ ...$.model, open: !$.model.open }),
    MovedLesson: ($, { step }) => ({ ...$.model, lessonStep: step }),
    LandedLesson: ($, { step }) => ({ ...$.model, lessonLanded: step }),
    PressedCheck: ($) => ({ ...$.model, checked: true }),
    // Out, then back in on the next press: a client navigation's empty hosts.
    PressedRemount: ($) => ({ ...$.model, shown: !$.model.shown, ready: $.model.shown ? false : $.model.ready }),
  },
  view: (h, model) => {
    const onOracle = (event: FigureEvent) =>
      event._tag === "Ready"
        ? LabMessage.ReadiedOracle()
        : event._tag === "Stepped"
          ? LabMessage.MovedOracle({ step: event.step })
          : event._tag === "ChangedVariant"
            ? LabMessage.SwitchedOracle({ variant: event.variant, step: event.step })
            : Component.noop;
    const onLesson = (event: FigureEvent) =>
      event._tag === "Stepped" ? LabMessage.MovedLesson({ step: event.step }) : event._tag === "Landed" ? LabMessage.LandedLesson({ step: event.step }) : Component.noop;
    const figures = model.shown
      ? [
          h.section.class("lab-cell").attr("id", "home-1").children(FigureHost(h, { id: "oversell", fig: "Fig 1", load: "eager" })),
          h.p.class("lab-spacer").children("Spacer: the cards below start out of range (600 px), so they load as the reader scrolls."),
          h.section.class("lab-cell").attr("id", "home-2").children(FigureHost(h, { id: "lease", fig: "Fig 2", load: "near", caption: "ttla found these 7 steps. No shorter order breaks the rule." })),
          h.section.class("lab-cell").attr("id", "home-3").children(FigureHost(h, { id: "checker", fig: "Fig 3", load: "near" })),
          h.section
            .class("lab-cell")
            .attr("id", "docs")
            .children(
              FigureHost(h, { id: "oracle", fig: "Fig 1", load: "near", step: model.step, variant: model.variant }, onOracle),
              FigureSteps(h, {
                id: "oracle",
                step: model.step,
                variant: model.variant,
                open: model.open,
                ready: model.ready,
                onPick: (step) => LabMessage.PickedStep({ step }),
                onToggle: LabMessage.ToggledSteps(),
              }),
            ),
          h.section
            .class("lab-cell lab-lesson")
            .attr("id", "lesson")
            .attr("data-landed", String(model.lessonLanded))
            .children(FigureHost(h, { id: "ticket", load: "eager", plate: false, stageLabel: "The ticket machine, step by step", step: model.lessonStep, live: LESSON_RUN }, onLesson)),
        ]
      : [];
    return h.main.class("lab").children(
      h.h1("Figure host lab"),
      h.p.class("lab-bar").children(
        h.button.attr("type", "button").attr("id", "remount").on("click", LabMessage.PressedRemount()).children("Remount"),
        h.button.attr("type", "button").attr("id", "check").on("click", LabMessage.PressedCheck()).children("Check"),
      ),
      ...figures,
      h.section
        .class("lab-cell")
        .attr("id", "playground")
        .children(model.checked ? FigureHost(h, { id: "oversell", load: "none", controls: false, live: PLAYGROUND_RUN }) : h.p("No check yet.")),
    );
  },
});

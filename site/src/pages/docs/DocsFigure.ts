/**
 * The docs' figure host and step list, in their own chunk (`components.DocsFigure`, `components.DocsFigureSteps`
 * in src/components/shell/pages.ts): only two of the sixteen docs articles place a figure, so `/docs` and
 * the other fourteen articles never download `FigureHost`, `FigureSteps` or the figure stepper runtime.
 */
import { Schema } from "effect";
import { Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { FigureHost, type FigureEvent } from "../../components/ui/FigureHost.ts";
import { manifestOf } from "../../figures/parts.ts";
import { FigureIdSchema, type FigureId } from "../../figures/schemas.ts";
import { FigureSteps } from "../../figures/steps.ts";

const FigureVariantSchema = Schema.Literals(["default", "fixed"]);

export const DocsFigureEvents = UiSchema.TaggedEnum({
  Moved: { step: Schema.Number, variant: Schema.NullOr(FigureVariantSchema), ready: Schema.Boolean },
});

const DocsFigureMessage = UiSchema.TaggedEnum({
  Moved: { step: Schema.Number, variant: Schema.NullOr(FigureVariantSchema), ready: Schema.Boolean },
});

const onFigure = (event: FigureEvent) => {
  switch (event._tag) {
    case "Ready":
      return DocsFigureMessage.Moved({ step: event.step, variant: event.variant, ready: true });
    case "Stepped":
      return DocsFigureMessage.Moved({ step: event.step, variant: null, ready: true });
    case "ChangedVariant":
      return DocsFigureMessage.Moved({ step: event.step, variant: event.variant, ready: true });
    case "Landed":
    case "Failed":
      return Component.noop;
  }
};

export const DocsFigure = Html.component({
  name: "DocsFigure",
  props: Schema.Struct({
    id: FigureIdSchema,
    fig: Schema.String,
    variant: FigureVariantSchema,
    step: Schema.NullOr(Schema.Number),
  }),
  model: Schema.Null,
  message: DocsFigureMessage,
  events: DocsFigureEvents,
}).make({
  init: () => null,
  update: {
    Moved: ($, payload) => $.emit(DocsFigureEvents.Moved(payload)),
  },
  view: (h) =>
    FigureHost(
      h,
      {
        id: h.props.id,
        fig: h.props.fig,
        load: "eager",
        terms: "state",
        variant: h.props.variant,
        ...(h.props.step === null ? {} : { step: h.props.step }),
      },
      onFigure,
    ).key(`figure-${h.props.id}`),
});

export const DocsFigureStepsEvents = UiSchema.TaggedEnum({
  PickedStep: { step: Schema.Number },
  ToggledSteps: {},
});

const DocsFigureStepsMessage = UiSchema.TaggedEnum({
  PickedStep: { step: Schema.Number },
  ToggledSteps: {},
});

/** The step the figure shows, or its run's last before it has said (where it starts). */
const figureStepOf = (id: FigureId, step: number | null, variant: "default" | "fixed"): number => {
  if (step !== null) return step;
  const steps = variant === "fixed" ? manifestOf(id).steps.fixed : manifestOf(id).steps.default;
  if (steps === undefined || steps.length === 0) throw new Error(`[docs] ${id} has no ${variant} steps`);
  return steps.length - 1;
};

export const DocsFigureSteps = Html.component({
  name: "DocsFigureSteps",
  props: Schema.Struct({
    id: FigureIdSchema,
    step: Schema.NullOr(Schema.Number),
    variant: FigureVariantSchema,
    open: Schema.Boolean,
    ready: Schema.Boolean,
  }),
  model: Schema.Null,
  message: DocsFigureStepsMessage,
  events: DocsFigureStepsEvents,
}).make({
  init: () => null,
  update: {
    PickedStep: ($, { step }) => $.emit(DocsFigureStepsEvents.PickedStep({ step })),
    ToggledSteps: ($) => $.emit(DocsFigureStepsEvents.ToggledSteps()),
  },
  view: (h) =>
    FigureSteps(h, {
      id: h.props.id,
      step: figureStepOf(h.props.id, h.props.step, h.props.variant),
      variant: h.props.variant,
      open: h.props.open,
      ready: h.props.ready,
      onPick: (step) => DocsFigureStepsMessage.PickedStep({ step }),
      onToggle: DocsFigureStepsMessage.ToggledSteps(),
      terms: "state",
    }),
});

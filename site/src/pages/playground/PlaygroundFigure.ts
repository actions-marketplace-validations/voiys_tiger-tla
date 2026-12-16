/**
 * The playground's live figure, in its own chunk (`components.PlaygroundFigure` in src/components/shell/pages.ts):
 * no figure exists until a reader runs Check on a Start here example, so initial `/playground` loads never
 * download `FigureHost`, `manifest.gen.ts` or the figure stepper runtime.
 */
import { Schema } from "effect";
import { Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { FigureHost } from "../../components/ui/FigureHost.ts";
import { FigureIdSchema, FigureTraceSchema } from "../../figures/schemas.ts";

export const PlaygroundFigureEvents = UiSchema.TaggedEnum({
  Stepped: { index: Schema.Number },
  FailedRun: { message: Schema.String },
});

const PlaygroundFigureMessage = UiSchema.TaggedEnum({
  Stepped: { index: Schema.Number },
  FailedRun: { message: Schema.String },
});

export const PlaygroundFigure = Html.component({
  name: "PlaygroundFigure",
  props: Schema.Struct({
    id: FigureIdSchema,
    live: FigureTraceSchema,
    step: Schema.Number,
  }),
  model: Schema.Null,
  message: PlaygroundFigureMessage,
  events: PlaygroundFigureEvents,
}).make({
  init: () => null,
  update: {
    Stepped: ($, { index }) => $.emit(PlaygroundFigureEvents.Stepped({ index })),
    FailedRun: ($, { message }) => $.emit(PlaygroundFigureEvents.FailedRun({ message })),
  },
  view: (h) =>
    FigureHost(h, { id: h.props.id, load: "none", controls: false, live: h.props.live, step: h.props.step }, (event) =>
      event._tag === "Stepped" && event.by === "reader"
        ? PlaygroundFigureMessage.Stepped({ index: event.step })
        : event._tag === "Failed" && event.reason === "live"
          ? PlaygroundFigureMessage.FailedRun({ message: event.message })
          : Component.noop,
    ),
});

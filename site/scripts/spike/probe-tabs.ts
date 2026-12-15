import { Effect, Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html, HtmlServer } from "effect/ui/html";
import { Button, makeTabs } from "effect/ui/kit";

const Os = Schema.Literals(["shell", "npm"]);
const OsTabs = makeTabs({ value: Os });
const tabs = Os.literals.map((value) => ({ value, keepMounted: true }));
const Msg = UiSchema.TaggedEnum({ Selected: { value: Os }, Pressed: {} });

const App = Html.component({ name: "Probe", model: Schema.Struct({ tab: Os }), message: Msg }).make({
  init: () => ({ tab: "shell" as const }),
  update: { Selected: ($, { value }) => $.evolve({ tab: value }), Pressed: ($) => $.model },
  view: (h, model) =>
    h.div.class("wrap").children(
      OsTabs(h, {
        props: { value: model.tab, tabs },
        onEmit: { Selected: ({ value }) => Msg.Selected({ value }) },
        view: (parts) =>
          parts.root(h.div).class("ui-tabs").children(
            parts.list(h.div).class("ui-tablist").attr("aria-label", "Install method").children(
              tabs.map(({ value }) => parts.tab({ element: h.button, value }).class("ui-tab").children(value)),
            ),
            tabs.map(({ value }) => parts.panel({ element: h.div, value })?.class("ui-tabpanel").children(`panel ${value}`)),
          ),
      }),
      Button(h, { onPress: Msg.Pressed() }).class("ui-copy").attr("aria-label", "Copy").children("copy"),
    ),
});

const out = await Effect.runPromise(HtmlServer.renderToHtml(App, {}));
console.log(out.html);
console.log(JSON.stringify(out.state).slice(0, 600));
console.log("head:", out.head, "| html attrs:", out.htmlAttributes);

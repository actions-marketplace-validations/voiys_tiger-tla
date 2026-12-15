// SPIKE: a minimal Foldkit 0.171.1 application for probing renderToString + Runtime.hydrate (not part of the site).
// Three hosts the view does not fill: a plain childless div, a div with trusted InnerHTML, and a custom element.
import { Schema } from "effect";
import type { Runtime } from "foldkit";
import type { Document, HtmlBuilder } from "foldkit/html";
import { defineMessageUnion } from "foldkit/message";

export const CARD = '<div class="card"><svg viewBox="0 0 10 10"><rect id="art" width="10" height="10"></rect></svg><p id="caption">server card</p></div>';
export const Model = Schema.Struct({ tab: Schema.String });
export type Model = typeof Model.Type;
export const Flags = Schema.Struct({ tab: Schema.String });
export type Flags = typeof Flags.Type;
export const Message = defineMessageUnion({ ClickedTab: { tab: Schema.String } });
export type Message = typeof Message.Type;
export const init: Runtime.ApplicationInit<Model, Message, Flags> = (flags) => ({ model: { tab: flags.tab } });
export const update = (model: Model, message: Message) => Message.match(message, { ClickedTab: ({ tab }) => ({ model: { ...model, tab } }) });
export const view = (model: Model, h: HtmlBuilder<Message>): Document => ({
  title: "foldkit hydrate probe",
  body: h.div([h.Id("app")], [
    h.h1([h.Id("title")], ["Probe"]),
    h.div([h.Role("tablist")], ["shell", "npm"].map((tab) => h.button([h.Id(`tab-${tab}`), h.AriaSelected(model.tab === tab), h.OnClick(Message.ClickedTab({ tab }))], [tab]))),
    h.keyed("div")("plain", [h.Id("plain-host")], []),
    h.div([h.Id("inner-host"), h.InnerHTML(CARD)], []),
    // An autonomous custom element (its tag has a hyphen); built through keyed() with a cast, as the probe only needs the tag.
    (h.keyed as unknown as (tag: string) => (key: string, attributes: ReadonlyArray<unknown>, children: ReadonlyArray<unknown>) => ReturnType<typeof h.div>)("tiger-x")("custom", [h.Id("custom-host")], []),
  ]),
});

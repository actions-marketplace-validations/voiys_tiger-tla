/**
 * /downloads: an Effect UI component. Its content is
 * `downloadsContent` (content.ts) over the Effect UI kit, with the install tabs as a part of their own
 * (`InstallTabsPart`: the server selects Shell, the browser then the visitor's tab; if its code does not
 * arrive, its box says so and the page stays).
 */
import "./downloads.css";

import { Html } from "effect/ui/html";
import { Schema } from "effect";
import { UiSchema } from "effect/ui";

import { ReloadPage, failureFallback } from "../../components/shell/failure.ts";
import { kitFor } from "../../components/ui/kit.ts";
import { pageHead } from "../../head/pageHead.ts";
import { PageProps } from "../../routes.ts";
import { downloadsContent } from "./content.ts";
import { downloadsHead } from "./head.ts";
import { InstallTabsPart } from "./installTabsPart.ts";
import { NEUTRAL_INSTALL_TAB } from "./installTabs.ts";

const Message = UiSchema.TaggedEnum({ ClickedReload: {} });

export const Page = Html.component({
  name: "DownloadsPage",
  props: PageProps,
  model: Schema.Null,
  message: Message,
}).make({
  init: () => null,
  update: { ClickedReload: ($) => $.run(ReloadPage.make()) },
  head: ($) => pageHead(downloadsHead($.props.origin)),
  view: (h) =>
    downloadsContent(kitFor(h), {
      installTabs: InstallTabsPart(h, { key: "install", props: { initialTab: NEUTRAL_INSTALL_TAB }, fallback: failureFallback(h, Message.ClickedReload(), false) }),
    }),
});

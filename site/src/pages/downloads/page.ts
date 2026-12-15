/**
 * /downloads, the reference page (MIGRATION.md section 3): an Effect UI component. Its content is
 * `downloadsContent` (content.ts) over the Effect UI kit, with the install tabs as the
 * `InstallMethodTabs` component (the server selects Shell; the browser then selects the visitor's tab).
 */
import "./downloads.css";

import { Schema } from "effect";
import { Head } from "effect/ui";
import { Html } from "effect/ui/html";

import { kitFor } from "../../components/ui/kit.ts";
import { AppRoute } from "../../routes.ts";
import { downloadsContent } from "./content.ts";
import { DOWNLOADS } from "./copy.ts";
import { InstallMethodTabs } from "./InstallMethodTabs.ts";
import { NEUTRAL_INSTALL_TAB } from "./installTabs.ts";

export const Page = Html.component({
  name: "DownloadsPage",
  props: Schema.Struct({ route: AppRoute }),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: ($) => $.model,
  head: () => [Head.title(DOWNLOADS.title)],
  view: (h) => downloadsContent(kitFor(h), { installTabs: InstallMethodTabs(h, { key: "install", props: { initialTab: NEUTRAL_INSTALL_TAB } }) }) as never,
});

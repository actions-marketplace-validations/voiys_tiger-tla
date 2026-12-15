/**
 * `/` on Effect UI: one component, server-rendered by the Worker and hydrated
 * by the browser. Its content is `homeContent` (content.ts) over the site's kit.
 *
 * - No state of its own: every action on the page is a link (BrowserRouter follows the page links;
 *   `#benchmarks`, `#install` and `#a-harder-one` stay on the page). What the page lets a reader change
 *   belongs to its parts: the file tabs (`FileTabs`), the install tabs (`InstallMethodTabs`), each copy
 *   button's tip, each figure's step (the shared `FigureHost` and its mount).
 * - No Commands, Queries or Subscriptions: the side effects are the parts' (the clipboard, the
 *   remembered install tab, a figure's drawing loading near the viewport).
 * - The head is head.ts's (title, description, canonical, cards, JSON-LD).
 * - A figure cell is the shared figure host (figures.ts says how each is loaded), or, for a figure that
 *   is not ready yet, its story as text (`figureFallback`).
 */
import "./landing.css";

import { Schema } from "effect";
import { Html } from "effect/ui/html";

import { FigureHost } from "../../components/ui/FigureHost.ts";
import { kitFor } from "../../components/ui/kit.ts";
import { isFigureReady } from "../../figures/parts.ts";
import { pageHead } from "../../head/pageHead.ts";
import { PageProps } from "../../routes.ts";
import { figureFallback, homeContent } from "./content.ts";
import { homeFigureArgs } from "./figures.ts";
import { homeHead } from "./head.ts";

export const Page = Html.component({
  name: "HomePage",
  props: PageProps,
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: ($) => $.model,
  head: ($) => pageHead(homeHead($.props.origin)),
  view: (h) => {
    const k = kitFor(h);
    return homeContent(h, k, { figure: (id) => (isFigureReady(id) ? FigureHost(h, homeFigureArgs(id)) : figureFallback(k, id)) });
  },
});

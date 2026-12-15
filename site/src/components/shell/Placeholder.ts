/**
 * TEMPORARY, the only temporary thing left of the move (MIGRATION.md section 2): the page a route shows
 * until its owner's Effect UI page lands. The shell around a heading with the route's title and one line.
 * Deleted with the last `placeholderPage` call.
 *
 *   // src/pages/playground/page.ts, until the playground owner's page lands:
 *   export const Page = placeholderPage("playground");
 *
 * Statuses stay the Worker's (server/seo.ts): a route that exists is a 200, an unknown one a 404.
 * The class `page-placeholder` marks it, so test/pages.test.ts compares the head, header and footer of such a
 * route with its golden and leaves the page out until the port lands.
 */
import { Schema } from "effect";
import { Head } from "effect/ui";
import { Html } from "effect/ui/html";

import { fallbackTitleForRoute } from "../../contracts.ts";
import { AppRoute, toSiteRoute, type PageOf } from "../../routes.ts";
import { kitFor } from "../ui/kit.ts";

export const PLACEHOLDER_LINE = "This page is being moved to the new app.";

/** The heading: the document title's first part ("Documentation", "Chapter 1: States", "Playground"). */
const headingOf = (route: AppRoute): string => fallbackTitleForRoute(toSiteRoute(route)).split(" · ")[0] ?? "";

export const placeholderPage = (page: Exclude<PageOf, "downloads" | "not-found">) =>
  Html.component({
    name: `Placeholder_${page}`,
    props: Schema.Struct({ route: AppRoute }),
    model: Schema.Null,
    message: Schema.Never,
  }).make({
    init: () => null,
    update: ($) => $.model,
    head: ($) => [Head.title(fallbackTitleForRoute(toSiteRoute($.props.route)))],
    view: (h) => {
      const k = kitFor(h);
      return k.cell({ as: "section", labelledBy: "placeholder-title", class: `page-placeholder page-placeholder--${page}` }, [
        k.heading(1, [headingOf(h.props.route)], { id: "placeholder-title" }),
        k.lead([PLACEHOLDER_LINE]),
      ]);
    },
  });

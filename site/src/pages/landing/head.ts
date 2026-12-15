/** The home page's head (src/head/site.ts): the site as a SoftwareApplication. */
import { SITE_TITLES } from "../../contracts.ts";
import { SITE_DESCRIPTION } from "../../content/agent/facts.ts";
import { pageHeadFor, softwareApplication } from "../../head/site.ts";
import type { PageHeadInput } from "../../head/pageHead.ts";

export const homeHead = (origin: string): PageHeadInput =>
  pageHeadFor({ _tag: "Home" }, origin, {
    title: SITE_TITLES.home,
    description: SITE_DESCRIPTION,
    ogImagePath: "/og/page/home.png",
    jsonLd: softwareApplication(origin),
  });

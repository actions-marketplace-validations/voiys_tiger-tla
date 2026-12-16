/**
 * A page's Markdown twin as one string: the front matter, the heading, the line for agents, the body. The Worker
 * serves it at `<path>.md` (src/server/markdown.ts), and a page's "Copy page as Markdown" copies the same string,
 * so both come from here. Pure and DOM-free: the Worker and the browser import it.
 *
 *   markdownDocument(origin, route, { title, heading, description, body })
 *   markdownUrlFor(origin, "/docs/reference/cli#exit-codes")   // ".../docs/reference/cli.md#exit-codes"
 */
import { markdownPathFor, parseSitePath, sitePathFor, type SiteRoute } from "../contracts.ts";

export const AGENT_CALLOUT =
  "> For agents: every page is Markdown at its URL + `.md` (or send `Accept: text/markdown`). Index: /llms.txt · everything in one file: /llms-full.txt · cold-start skill: /skill.md";

/** YAML double-quoted scalar (JSON strings are valid YAML). */
export const yaml = (value: string): string => JSON.stringify(value);

/**
 * The Markdown mirror URL for a site-relative link (`/docs`, `/playground?preset=x`,
 * `/learn/01-states#toy`), keeping the fragment; links without a mirror stay as they are.
 */
export const markdownUrlFor = (origin: string, path: string): string => {
  const hashAt = path.indexOf("#");
  const fragment = hashAt === -1 ? "" : path.slice(hashAt);
  const beforeHash = hashAt === -1 ? path : path.slice(0, hashAt);
  const queryAt = beforeHash.indexOf("?");
  const pathname = queryAt === -1 ? beforeHash : beforeHash.slice(0, queryAt);
  const search = queryAt === -1 ? "" : beforeHash.slice(queryAt);
  const mirror = markdownPathFor(parseSitePath(pathname, search));
  return mirror === null ? `${origin}${path}` : `${origin}${mirror}${fragment}`;
};

/** A page as Markdown: front matter (title, description, canonical and mirror URLs), its H1, the agents' line, its body. */
export const markdownDocument = (
  origin: string,
  route: SiteRoute,
  fields: { readonly title: string; readonly heading: string; readonly description: string; readonly body: string },
): string => {
  const canonical = `${origin}${sitePathFor(route)}`;
  const mirror = markdownPathFor(route);
  return [
    "---",
    `title: ${yaml(fields.title)}`,
    `description: ${yaml(fields.description.replace(/\s+/g, " ").trim())}`,
    `canonical: ${yaml(canonical)}`,
    ...(mirror === null ? [] : [`markdown: ${yaml(`${origin}${mirror}`)}`]),
    `llms: ${yaml(`${origin}/llms.txt`)}`,
    "---",
    "",
    `# ${fields.heading}`,
    "",
    AGENT_CALLOUT,
    "",
    fields.body.trim(),
    "",
  ].join("\n");
};

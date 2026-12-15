/**
 * The host registry (MIGRATION.md section 5): how the Worker fills each host element the App's views
 * leave empty, the one place trusted HTML enters a page. Each filler is a pure function of the host's
 * attributes, owned by the region's code; the line that names it here is the architect's.
 *
 * - `fill`: the host's first frame, from its attributes.
 * - `view: true`: a host of this tag may be empty on purpose, with `data-first-frame="view"`: the view
 *   draws the first frame beside it and the Mount takes over (the playground's editor and graph, a
 *   figure that exists only after a check).
 *
 * `fillHosts` throws for: an unknown tiger-* tag, a host with children (hosts are childless), a host
 * without `data-first-frame="view"` that has no filler, one with it whose tag may not be empty, and an
 * empty frame.
 */
import { fillFigure } from "../figures/fill.ts";
import type { HostTag } from "../hostTags.ts";
import { TOY_FIRST_FRAMES } from "../pages/learn/firstFrames.gen.ts";
import { graphPartSkeletonHtml } from "../pages/learn/studioTrees.ts";

export type HostFiller = (attrs: Readonly<Record<string, string>>) => string;

export interface HostEntry {
  readonly fill?: HostFiller;
  readonly view?: true;
}

const required = (attrs: Readonly<Record<string, string>>, tag: string, name: string): string => {
  const value = attrs[name];
  if (value === undefined || value === "") throw new Error(`[hosts] a ${tag} host has no ${name}`);
  return value;
};

export const HOSTS: { readonly [Tag in HostTag]: HostEntry } = {
  "tiger-figure": { fill: (attrs) => fillFigure(attrs), view: true },
  "tiger-toy": {
    fill: (attrs) => {
      const toy = required(attrs, "tiger-toy", "data-toy");
      const frame = TOY_FIRST_FRAMES[toy];
      if (frame === undefined) throw new Error(`[hosts] tiger-toy "${toy}" has no first frame in firstFrames.gen.ts`);
      return frame;
    },
  },
  "tiger-state-graph": { fill: (attrs) => graphPartSkeletonHtml(required(attrs, "tiger-state-graph", "data-id-base")) },
  "tiger-editor": { view: true },
  "tiger-graph": { view: true },
};

const ENTITY: Readonly<Record<string, string>> = { "&amp;": "&", "&quot;": '"', "&#39;": "'", "&lt;": "<", "&gt;": ">" };
const attributesOf = (source: string): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const match of source.matchAll(/([^\s"'>/=]+)(?:="([^"]*)")?/g)) out[match[1] ?? ""] = (match[2] ?? "").replace(/&(?:amp|quot|#39|lt|gt);/g, (entity) => ENTITY[entity] ?? entity);
  return out;
};

/** Every host start tag the server rendered, and whether its end tag follows at once (hosts are childless). */
const HOST_START = /<(tiger-[a-z-]+)((?:\s+[^\s"'>/=]+(?:="[^"]*")?)*)\s*>(<\/\1>)?/g;

/** Fills each empty host element with its first frame, by its tag's entry in `HOSTS`. */
export const fillHosts = (html: string, hosts: { readonly [tag: string]: HostEntry | undefined } = HOSTS): string =>
  html.replace(HOST_START, (whole, tag: string, source: string, end: string | undefined) => {
    const entry = Object.hasOwn(hosts, tag) ? hosts[tag] : undefined;
    if (entry === undefined) throw new Error(`[hosts] <${tag}> is not a registered host (src/hostTags.ts, src/server/hosts.ts)`);
    if (end === undefined) throw new Error(`[hosts] <${tag}> was rendered with children: a host is childless, its code draws in it`);
    const attrs = attributesOf(source);
    if (attrs["data-first-frame"] === "view") {
      if (entry.view !== true) throw new Error(`[hosts] <${tag}> may not be empty on purpose (data-first-frame="view")`);
      return whole;
    }
    if (entry.fill === undefined) throw new Error(`[hosts] <${tag}> has no filler: draw it with data-first-frame="view" and draw its first frame in the view`);
    const frame = entry.fill(attrs);
    if (frame === "") throw new Error(`[hosts] the filler of <${tag}${source}> returned an empty frame`);
    return `<${tag}${source}>${frame}</${tag}>`;
  });

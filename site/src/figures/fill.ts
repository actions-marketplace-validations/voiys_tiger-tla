/**
 * The `tiger-figure` filler (MIGRATION.md section 5), for the Worker's host registry (src/server/hosts.ts):
 * the host's attributes in, its first frame out, pure. It imports static.ts (every ready drawing), so it is
 * the Worker's alone: browser code never imports this module (attach.ts writes the same frame from frame.ts).
 *
 *   fillFigure({ "data-figure": "oversell", "data-load": "eager", "data-fig": "Fig 1" })   // the posed card
 *   fillFigure({ "data-figure": "lease", "data-load": "near", "data-fig": "Fig 2" })       // the reserved card
 *
 * A host with `data-load="none"` carries `data-first-frame="view"`: fillHosts leaves it empty, so it never
 * reaches here (and this throws if it does).
 */
import { figureArgsOfAttrs } from "./hostArgs.ts";
import { figureFrameHtml } from "./frame.ts";
import { providedParts } from "./parts.ts";
import "./static.ts";

export function fillFigure(attrs: Readonly<Record<string, string>>): string {
  const args = figureArgsOfAttrs(attrs);
  if (args.load === "none") throw new Error(`[figure] ${args.id}: a host with data-load="none" is empty on purpose; fillHosts must not fill it`);
  if (args.load === "near") return figureFrameHtml(args, null);
  const parts = providedParts(args.id);
  if (parts === null) throw new Error(`[figure] ${args.id}: static.ts did not provide the drawing`);
  return figureFrameHtml(args, parts);
}

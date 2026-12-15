/**
 * Test helpers for Effect UI views: render a view function or a component on the server, and compare
 * markup element by element (tag, sorted attributes, text), ignoring hydration comments.
 */
import { Effect, Schema } from "effect";
import { Html, HtmlServer } from "effect/ui/html";

/** Server-renders `view` inside a throwaway root component and returns its HTML (comments removed). */
export const renderView = async (view: (h: Html.H<never>) => unknown): Promise<string> => {
  const Root = Html.component({ name: "TestRoot", model: Schema.Null, message: Schema.Never }).make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => view(h) as never,
  });
  const rendered = await Effect.runPromise(HtmlServer.renderToHtml(Root, {}));
  if (rendered.failures.length > 0) throw new Error(`render failed: ${JSON.stringify(rendered.failures)}`);
  return stripComments(rendered.html);
};

export const stripComments = (html: string): string => html.replace(/<!--[\s\S]*?-->/g, "");

export interface MarkupEntry {
  readonly kind: "el" | "text";
  readonly value: string;
}

/** The markup as a list: each element as `tag a=1 b=2` (attributes sorted, `drop` removed), and each text run. */
export const markupOf = (html: string, drop: ReadonlyArray<string> = []): ReadonlyArray<MarkupEntry> => {
  const out: Array<MarkupEntry> = [];
  const pattern = /<(\/?)([a-zA-Z][a-zA-Z0-9-]*)((?:\s+[^\s=>]+(?:="[^"]*")?)*)\s*\/?>|([^<]+)/g;
  for (const match of stripComments(html).matchAll(pattern)) {
    if (match[4] !== undefined) {
      if (match[4] !== "") out.push({ kind: "text", value: match[4] });
      continue;
    }
    if (match[1] === "/") continue;
    const attrs = [...(match[3] ?? "").matchAll(/([^\s=]+)(?:="([^"]*)")?/g)]
      .map(([, name, value]) => [name ?? "", value ?? ""] as const)
      .filter(([name]) => !drop.includes(name))
      .sort(([a], [b]) => a.localeCompare(b));
    out.push({ kind: "el", value: `${match[2]} ${attrs.map(([n, v]) => `${n}=${v}`).join(" ")}`.trim() });
  }
  // Adjacent text runs merge (one renderer may split "a" "b" where the other writes "ab").
  const merged: Array<MarkupEntry> = [];
  for (const entry of out) {
    const last = merged[merged.length - 1];
    if (entry.kind === "text" && last?.kind === "text") merged[merged.length - 1] = { kind: "text", value: last.value + entry.value };
    else merged.push(entry);
  }
  return merged;
};

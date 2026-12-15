/**
 * Chapter strings mark code with backticks (`Next`, `x' = x + 1`). Every chapter string reaches the
 * page through one of these two, never as raw text:
 *
 *   inline(text)   running text: backticked spans become the kit's inline `code()` (mono, never
 *                  broken at a hyphen), and "TLA+" gets the raised plus
 *   plain(text)    the same words with the marks dropped, for what must stay plain text: titles,
 *                  accessible names, a sentence set through textContent
 *
 * DOM-free: the Worker and the client render from it.
 */
import { code, withTlaPlus } from "../../ui/components.ts";
import { el, toHtml, type Child, type UiNode } from "../../ui/tree.ts";

const MARKED = /(`[^`]+`)/;

export const inline = (text: string): ReadonlyArray<Child> =>
  text
    .split(MARKED)
    .flatMap((part) => (part.length > 2 && part.startsWith("`") && part.endsWith("`") ? [code(part.slice(1, -1))] : withTlaPlus(part, { plain: true })));

/** `inline(text)` as escaped HTML (for a live sentence that changes after the page mounted). */
export const inlineHtml = (text: string): string => toHtml(el("span", {}, inline(text)).children as ReadonlyArray<UiNode>);

export const plain = (text: string): string => text.replace(/`([^`]+)`/g, "$1");

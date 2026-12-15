// SPIKE: hydrates the probe page and reports which server nodes survived. ?mismatch tampers the Flags payload.
import { Runtime } from "foldkit";
import { Flags, Message, Model, init, update, view } from "./app.ts";

customElements.define("tiger-x", class extends HTMLElement {});
const marks: Record<string, Element | null> = {
  title: document.getElementById("title"),
  tab: document.getElementById("tab-shell"),
  plainCard: document.querySelector("#plain-host .card"),
  innerArt: document.querySelector("#inner-host #art"),
  customArt: document.querySelector("#custom-host #art"),
};
if (location.search.includes("mismatch")) {
  const payload = document.querySelector("script[data-foldkit-flags]");
  if (payload !== null) payload.textContent = JSON.stringify({ tab: "npm" });
}
const counts = { added: 0, removed: 0, attributes: 0 };
const warnings: Array<string> = [];
const warn = console.warn;
console.warn = (...args: Array<unknown>) => { warnings.push(args.map(String).join(" ").slice(0, 200)); warn(...args); };
new MutationObserver((records) => {
  for (const r of records) { counts.added += r.addedNodes.length; counts.removed += r.removedNodes.length; if (r.type === "attributes") counts.attributes += 1; }
}).observe(document.body, { subtree: true, childList: true, attributes: true });
let error: string | null = null;
try {
  Runtime.hydrate(Runtime.makeApplication({ Model, Flags, init, update, view, container: document.getElementById("root") as HTMLElement }), { buildId: "spike-build" });
} catch (e) {
  error = String(e);
}
setTimeout(() => {
  const same: Record<string, boolean> = {};
  for (const [name, node] of Object.entries(marks)) same[name] = node !== null && document.contains(node);
  (window as unknown as { __probe: unknown }).__probe = {
    error, warnings, counts, same,
    plainHostChildren: document.getElementById("plain-host")?.childNodes.length ?? null,
    customHostChildren: document.getElementById("custom-host")?.childNodes.length ?? null,
    selected: document.querySelector('[aria-selected="true"]')?.id ?? null,
    refused: document.body.hasAttribute("inert"),
  };
}, 500);

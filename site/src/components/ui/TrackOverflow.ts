/**
 * Overflow state for a scroll region or a tab row, owned by the element itself (it used to live in
 * behaviors.ts and was reconciled away by hydration). Put it on the element:
 *
 *   h.div.attrs({ class: "ui-tablist", ... }).onMount(TrackOverflow({ region: false }))
 *
 * - `data-overflow` "start" / "end" and `data-overflow-y` "top" / "bottom" name the cut edges
 *   (tokens.css fades them); kept up to date on resize and scroll.
 * - `region: true` (a `[data-scroll-region]`): the element keeps its tab stop only while it overflows,
 *   unless it is `data-scroll-region="links"` (reached through its links: fade only).
 * - A tab row keeps its selected tab in view, clear of the fade, when the selection changes.
 *
 * The view never writes these attributes, so a render never fights the mount. Its scope is the
 * element's life: the observers stop when the element goes.
 */
import { Effect, Schema } from "effect";
import { Component, Mount } from "effect/ui";

/** The fade's width (tokens.css --s4): a neighbour cut at the edge is always faded. */
const REVEAL_MARGIN = 24;

const setEdges = (element: HTMLElement, name: "data-overflow" | "data-overflow-y", edges: string): void => {
  if (edges === "") {
    if (element.hasAttribute(name)) element.removeAttribute(name);
  } else if (element.getAttribute(name) !== edges) {
    element.setAttribute(name, edges);
  }
};

const syncEdges = (element: HTMLElement): void => {
  const maxX = element.scrollWidth - element.clientWidth;
  setEdges(element, "data-overflow", maxX <= 1 ? "" : [element.scrollLeft > 1 ? "start" : "", element.scrollLeft < maxX - 1 ? "end" : ""].filter((e) => e !== "").join(" "));
  const maxY = element.scrollHeight - element.clientHeight;
  const scrollsY = maxY > 1 && getComputedStyle(element).overflowY !== "hidden";
  setEdges(element, "data-overflow-y", !scrollsY ? "" : [element.scrollTop > 1 ? "top" : "", element.scrollTop < maxY - 1 ? "bottom" : ""].filter((e) => e !== "").join(" "));
};

const syncTabStop = (region: HTMLElement): void => {
  if (region.dataset.scrollRegion === "links") return;
  const overflows = region.scrollWidth > region.clientWidth + 1 || region.scrollHeight > region.clientHeight + 1;
  if (overflows) {
    if (region.getAttribute("tabindex") !== "0") region.setAttribute("tabindex", "0");
  } else if (region.hasAttribute("tabindex")) {
    region.removeAttribute("tabindex");
  }
};

/** Scrolls the row sideways (never the page) so its selected tab is fully visible. */
const revealSelected = (list: HTMLElement): void => {
  const tab = list.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
  if (tab === null || list.scrollWidth <= list.clientWidth + 1) return;
  const tabBox = tab.getBoundingClientRect();
  const left = tabBox.left - list.getBoundingClientRect().left - list.clientLeft + list.scrollLeft;
  const right = left + tabBox.width;
  if (left - REVEAL_MARGIN < list.scrollLeft) list.scrollLeft = Math.max(0, left - REVEAL_MARGIN);
  else if (right + REVEAL_MARGIN > list.scrollLeft + list.clientWidth) list.scrollLeft = right + REVEAL_MARGIN - list.clientWidth;
};

export const TrackOverflow = Mount.make("TrackOverflow", { args: { region: Schema.Boolean } }, (node: HTMLElement, { region }) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      const isTabRow = node.getAttribute("role") === "tablist";
      const sync = (): void => {
        if (region) syncTabStop(node);
        if (isTabRow) revealSelected(node);
        syncEdges(node);
      };
      const onScroll = (): void => syncEdges(node);
      const resize = new ResizeObserver(sync);
      resize.observe(node);
      node.addEventListener("scroll", onScroll, { passive: true });
      const selection = isTabRow ? new MutationObserver(sync) : null;
      selection?.observe(node, { subtree: true, attributes: true, attributeFilter: ["aria-selected"] });
      sync();
      return () => {
        resize.disconnect();
        selection?.disconnect();
        node.removeEventListener("scroll", onScroll);
      };
    }),
    (stop) => Effect.sync(stop),
  ).pipe(Effect.as(Component.noop)),
);

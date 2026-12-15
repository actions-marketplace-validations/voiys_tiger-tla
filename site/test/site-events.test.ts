/**
 * The App hears SITE_EVENTS through `HtmlSubscription.onCustomEvent`, which listens on the document
 * (effect/ui/html HtmlSubscription). An event dispatched on `window` never reaches it: a legacy page's
 * `navigate` then did nothing (the playground's Create link stayed on /playground). Every dispatcher a
 * page reaches must use the document.
 */
import { afterEach, beforeEach, expect, test } from "bun:test";

import { legacyContext } from "../src/components/legacy/LegacyPage.ts";
import { SITE_EVENTS, setPageTitle } from "../src/contracts.ts";

const globals = globalThis as { document?: unknown; window?: unknown };
const saved = { document: globals.document, window: globals.window };

beforeEach(() => {
  globals.document = new EventTarget();
  globals.window = Object.assign(new EventTarget(), { location: { pathname: "/playground", search: "", href: "http://tiger.test/playground" } });
});
afterEach(() => {
  globals.document = saved.document;
  globals.window = saved.window;
});

test("a legacy page's PageContext and setPageTitle dispatch every SITE_EVENT on the document, none on window", () => {
  const onDocument: Array<string> = [];
  const onWindow: Array<string> = [];
  for (const type of Object.values(SITE_EVENTS)) {
    (globals.document as EventTarget).addEventListener(type, (event) => onDocument.push(`${type} ${JSON.stringify((event as CustomEvent).detail)}`));
    (globals.window as EventTarget).addEventListener(type, () => onWindow.push(type));
  }
  const { context, release } = legacyContext();
  context.navigate("/p/abcdefghij");
  context.setTheme("light");
  context.openSearch();
  setPageTitle("Sold twice · tiger-tla playground");
  release();
  expect(onDocument).toEqual([
    'tiger:navigate {"href":"/p/abcdefghij"}',
    'tiger:set-theme {"theme":"light"}',
    "tiger:open-search null",
    'tiger:set-title {"title":"Sold twice · tiger-tla playground","path":"/playground"}',
  ]);
  expect(onWindow).toEqual([]);
});

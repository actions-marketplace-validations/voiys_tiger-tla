#!/usr/bin/env bun
/**
 * The shell in a real browser, where a Story cannot reach: scroll and focus after a navigation, the theme a
 * cookie chose, and the parts whose code did not arrive. Runs against a served build:
 *
 *   SITE_BASE_URL=http://127.0.0.1:4820 bun test/browser/shell.ts
 *
 * Prints PASS or FAIL per check and exits 1 on any failure.
 */
import { launchChrome, sleep, type Tab } from "./cdp.ts";

const BASE = process.env.SITE_BASE_URL;
if (BASE === undefined || BASE === "") throw new Error("set SITE_BASE_URL to a served build (the Worker or the edge harness)");

const WIDE = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844, mobile: true };

const results: Array<{ readonly name: string; readonly ok: boolean; readonly detail: string }> = [];
const check = (name: string, ok: boolean, detail: unknown): void => {
  results.push({ name, ok, detail: JSON.stringify(detail) });
  console.log(`${ok ? "PASS" : "FAIL"} ${name} ${JSON.stringify(detail)}`);
};

/** Where an element sits in the viewport, and whether it has focus. */
const place = (tab: Tab, id: string) =>
  tab.eval<{ top: number | null; focused: boolean }>(
    `(() => { const e = document.getElementById(${JSON.stringify(id)}); return { top: e && Math.round(e.getBoundingClientRect().top), focused: document.activeElement === e }; })()`,
  );

/** The failure overlay of a part that opens over the page: in the viewport, with focus on its Reload. */
const overlay = (tab: Tab) =>
  tab.eval<{ shown: boolean; inView: boolean; focus: string }>(
    `(() => { const o = document.querySelector(".site-part-failed-overlay"); const r = o && o.getBoundingClientRect(); const a = document.activeElement; return { shown: !!o, inView: !!r && r.top >= 0 && r.bottom <= innerHeight && r.height > 0, focus: (a && a.textContent || "").trim() }; })()`,
  );

const browser = await launchChrome();
try {
  // A link to a #hash on a long page lands on it, whatever arrives late above it (the CLI reference's builder).
  for (const from of ["/docs", "/"]) {
    const tab = await browser.tab(WIDE);
    await tab.goto(`${BASE}${from}`);
    await tab.follow("/docs/reference/cli#checking");
    await sleep(2500);
    const at = await place(tab, "checking");
    check(`hash scroll ${from} -> /docs/reference/cli#checking`, at.top !== null && at.top >= 0 && at.top < 120 && at.focused, at);
  }

  // "Skip to content" puts focus in main, so the next Tab is in the page.
  for (const route of ["/", "/docs", "/downloads"]) {
    const tab = await browser.tab(WIDE);
    await tab.goto(`${BASE}${route}`);
    await tab.press("Tab");
    await tab.press("Enter");
    await sleep(400);
    check(`skip link ${route}`, (await tab.active()) === "MAIN#page-host.site-main", await tab.active());
  }

  // An "On this page" link moves focus to its heading.
  {
    const tab = await browser.tab(WIDE);
    await tab.goto(`${BASE}/docs/reference/cli`);
    await tab.click('nav a[href="#options"]');
    await sleep(400);
    const at = await place(tab, "options");
    check("on-this-page link focuses its heading", at.focused && at.top !== null && at.top >= 0 && at.top < 120, at);
  }

  // A search pick from the header's Search button: focus ends in the new page, not back on the button.
  for (const [from, query] of [["/docs/guides/pluscal", "benchmarks"], ["/downloads", "benchmarks"]] as const) {
    const tab = await browser.tab(WIDE);
    await tab.goto(`${BASE}${from}`);
    await tab.click(".site-search");
    await sleep(600);
    await tab.type(query);
    await sleep(500);
    await tab.press("Enter");
    await sleep(1500);
    check(`search button pick from ${from}`, (await tab.active()) === "MAIN#page-host.site-main", await tab.active());
  }

  // Widening past 1024 with the Menu drawer open: focus goes to the page, never to <body>.
  {
    const tab = await browser.tab(PHONE);
    await tab.goto(`${BASE}/learn`);
    await tab.tap(".site-menu-btn");
    await sleep(700);
    // Focus in the drawer (a keyboard reader's, or the kit's on open) is lost when the drawer is hidden.
    await tab.eval(`document.querySelector("#site-drawer a").focus()`);
    await tab.viewport({ width: 1100, height: 800 });
    await sleep(900);
    check("widen past 1024 with the drawer open", (await tab.active()) === "MAIN#page-host.site-main", await tab.active());
  }

  // The toggle's cookie with nothing stored and a light system: the page stays in the chosen dark theme.
  for (const route of ["/", "/docs"]) {
    const tab = await browser.tab(WIDE, async (t) => {
      await t.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "light" }] });
      await t.send("Network.enable");
      await t.send("Network.setCookie", { name: "tiger-tla-theme", value: "dark", url: BASE });
    });
    await tab.goto(`${BASE}${route}`, 1500);
    const theme = await tab.eval<string | undefined>("document.documentElement.dataset.theme");
    check(`theme cookie dark, light system ${route}`, theme === "dark", theme);
  }

  // The search's and the Menu drawer's code did not arrive: said where the reader looks, Reload focused.
  {
    const tab = await browser.tab(WIDE);
    await tab.goto(`${BASE}/docs`);
    await tab.block(/\/assets\/Search-[^/]*\.js/);
    await tab.press("k", process.platform === "darwin" ? 4 : 2);
    await sleep(1200);
    const o = await overlay(tab);
    check("search code blocked", o.shown && o.inView && o.focus === "Reload", o);
  }
  {
    const tab = await browser.tab(PHONE);
    await tab.goto(`${BASE}/docs`);
    await tab.block(/\/assets\/MenuDrawer-[^/]*\.js/);
    await tab.click(".site-menu-btn");
    await sleep(1200);
    const o = await overlay(tab);
    check("menu code blocked", o.shown && o.inView && o.focus === "Reload", o);
  }

  // The command builder's code did not arrive: its own box says so, on a cold load and after a navigation.
  {
    const tab = await browser.tab(WIDE, (t) => t.block(/\/assets\/CommandBuilder-[^/]*\.js/));
    await tab.goto(`${BASE}/docs/reference/cli`, 1500);
    const said = await tab.eval<boolean>(`document.querySelector("main").innerText.includes("This part did not load")`);
    check("builder code blocked, cold load", said, said);
    const other = await browser.tab(WIDE);
    await other.goto(`${BASE}/docs`);
    await other.block(/\/assets\/CommandBuilder-[^/]*\.js/);
    await other.follow("/docs/reference/cli");
    await sleep(1500);
    const saidAfter = await other.eval<boolean>(`document.querySelector("main").innerText.includes("This part did not load")`);
    check("builder code blocked, client navigation", saidAfter, saidAfter);
  }

  // A page whose code did not arrive after a client navigation: the tab's title says so (WCAG 2.4.2).
  {
    const tab = await browser.tab(WIDE);
    await tab.goto(`${BASE}/`);
    await tab.block(/\/assets\/page-[^/]*\.js/);
    await tab.follow("/learn");
    await sleep(1500);
    const title = await tab.eval<string>("document.title");
    check("failed page title", title === "This page did not load · tiger-tla", title);
  }

  // A figure whose drawing did not arrive: plain words on the page, no URL or browser message.
  {
    const tab = await browser.tab(WIDE, (t) => t.block(/\/assets\/[a-z]+\.art-[^/]*\.js/));
    // A client navigation, so the page's mount loads the drawing (a cold load is served posed by the Worker).
    await tab.goto(`${BASE}/docs`);
    await tab.follow("/docs/explanation/architecture");
    await sleep(2500);
    const text = await tab.eval<string>(`[...document.querySelectorAll(".fig-error")].map((e) => e.innerText).join(" | ")`);
    check("figure code blocked: plain words", text !== "" && !/https?:|Failed to fetch|import/i.test(text), text);
  }
} finally {
  await browser.close();
}

const failed = results.filter((r) => !r.ok);
console.log(`${results.length - failed.length} of ${results.length} passed`);
if (failed.length > 0) process.exit(1);

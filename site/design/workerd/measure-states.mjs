// Second pass for workerd.DESIGN.md: type steps between 390 and 1440, hover and focus states, frame rules.
// Runs ON the Boat. Usage: node measure-states.mjs <outDir>  ->  <outDir>/states.json
import { mkdirSync, writeFileSync } from "node:fs";
import puppeteer from "puppeteer-core";

const OUT = process.argv[2] ?? "out";
const BASE = "https://workerd.dev";
mkdirSync(OUT, { recursive: true });
const browser = await puppeteer.launch({ executablePath: "/usr/bin/google-chrome", headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage", "--hide-scrollbars", "--font-render-hinting=none", "--disable-gpu"], protocolTimeout: 180_000 });
const ua = (await browser.userAgent()).replace("HeadlessChrome", "Chrome");
const open = async (path, width, opts = {}) => {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setUserAgent(ua);
  await page.setViewport({ width, height: 900, deviceScaleFactor: 1, isMobile: width < 1024, hasTouch: width < 1024 });
  await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: opts.scheme ?? "light" }, { name: "prefers-reduced-motion", value: opts.reduce ? "reduce" : "no-preference" }]);
  await page.goto(BASE + path, { waitUntil: "networkidle0", timeout: 60_000 });
  await page.evaluate(() => document.fonts.ready);
  await new Promise((r) => setTimeout(r, 800));
  return { ctx, page };
};
const pick = (sel, props) => {
  const el = document.querySelector(sel);
  if (!el) return null;
  const cs = getComputedStyle(el);
  const r = el.getBoundingClientRect();
  return { sel, w: Math.round(r.width), h: Math.round(r.height), ...Object.fromEntries(props.map((p) => [p, cs.getPropertyValue(p)])) };
};
const TYPE = ["font-size", "line-height", "letter-spacing", "font-weight"];
const out = { userAgent: ua, browser: await browser.version(), measuredAt: new Date().toISOString(), steps: {}, hover: {}, focus: {}, frame: {}, reduced: {}, viewTransition: [] };

// 1. Type and frame steps on home.
for (const width of [1440, 1391, 1135, 1023, 768, 600, 540, 428, 400, 390]) {
  const { ctx, page } = await open("/", width);
  out.steps[width] = await page.evaluate((pickSrc, TYPE) => {
    const pick = new Function(`return (${pickSrc})`)();
    return {
      h1: pick(".hero h1", TYPE), lead: pick(".hero-intro", TYPE), h2: pick(".do-heading", TYPE), h3: pick(".use-case h3", TYPE),
      ctaH2: pick(".cta h2", TYPE), install: pick(".install-command code", TYPE), header: pick(".landing-header", ["padding-left", "box-shadow"]),
      page: pick(".landing-page", ["max-width", "padding-left", "padding-right", "margin-left"]),
      heroCopy: pick(".hero-copy", ["padding-top", "padding-left"]),
      docHeight: document.documentElement.scrollHeight,
    };
  }, pick.toString(), TYPE);
  await ctx.close();
}

// 2. Frame rules: pseudo-elements and shadows of the page wrappers at 1440 and 390.
for (const width of [1440, 390]) {
  const { ctx, page } = await open("/", width);
  out.frame[width] = await page.evaluate(() => {
    const res = [];
    for (const sel of [".landing-wrap", ".landing-page", "main", ".hero", ".landing-header", ".landing-footer"]) {
      const el = document.querySelector(sel);
      if (!el) continue;
      for (const pseudo of [null, "::before", "::after"]) {
        const cs = getComputedStyle(el, pseudo);
        if (pseudo && cs.content === "none") continue;
        res.push({ sel, pseudo, content: cs.content, position: cs.position, left: cs.left, right: cs.right, width: cs.width, background: cs.backgroundColor, boxShadow: cs.boxShadow, borderLeft: `${cs.borderLeftWidth} ${cs.borderLeftStyle} ${cs.borderLeftColor}`, borderRight: `${cs.borderRightWidth} ${cs.borderRightStyle} ${cs.borderRightColor}`, maxWidth: cs.maxWidth });
      }
    }
    return res;
  });
  await ctx.close();
}

// 3. Hover states (home 1440, docs 1440 light and dark).
const hoverRead = async (page, sel, props) => {
  const before = await page.evaluate(pick, sel, props);
  const handle = await page.$(sel);
  if (!handle) return { sel, missing: true };
  await handle.hover();
  await new Promise((r) => setTimeout(r, 700));
  const after = await page.evaluate(pick, sel, props);
  await page.mouse.move(1, 1);
  return { sel, before, after };
};
{
  const { ctx, page } = await open("/", 1440);
  const C = ["background-color", "color", "box-shadow", "text-decoration-style", "text-decoration-line", "transition-duration"];
  out.hover.home = [];
  for (const sel of [".button-dark", ".button-outline", ".install-command", ".code-copy", ".use-case h3 a", ".services-example a", ".cta-action"]) out.hover.home.push(await hoverRead(page, sel, C));
  // the nav wipe: the three fills' clip-path before and after hover
  const nav = await page.$(".landing-header .nav-link");
  const fills = async () => page.evaluate(() => [...document.querySelectorAll(".landing-header .nav-link:first-of-type .nav-fill")].map((f) => ({ cls: f.className, clip: getComputedStyle(f).clipPath, delay: getComputedStyle(f).transitionDelay, dur: getComputedStyle(f).transitionDuration })));
  out.hover.navBefore = await fills();
  await nav.hover();
  await new Promise((r) => setTimeout(r, 900));
  out.hover.navAfter = await fills();
  // focus: Tab once and twice
  await page.mouse.move(1, 1);
  for (let i = 0; i < 2; i++) {
    await page.keyboard.press("Tab");
    out.focus[`home-tab${i + 1}`] = await page.evaluate(() => { const a = document.activeElement; const cs = getComputedStyle(a); return { tag: a.tagName, cls: a.className?.baseVal ?? a.className, outline: `${cs.outlineWidth} ${cs.outlineStyle} ${cs.outlineColor}`, offset: cs.outlineOffset, boxShadow: cs.boxShadow }; });
  }
  await ctx.close();
}
for (const scheme of ["light", "dark"]) {
  const { ctx, page } = await open("/docs/services/durable-objects/", 1440, { scheme });
  const C = ["background-color", "color", "box-shadow", "text-decoration-style", "text-decoration-line", "text-decoration-color", "border-top-color"];
  out.hover[`docs-${scheme}`] = [];
  for (const sel of ["article p a", "#desktop-sidebar li a:not([aria-current])", "#desktop-sidebar a[aria-current]", ".nb-code-copy", "header.wd-header button"]) out.hover[`docs-${scheme}`].push(await hoverRead(page, sel, C));
  await page.mouse.move(1, 1);
  await page.keyboard.press("Tab");
  out.focus[`docs-${scheme}-tab1`] = await page.evaluate(() => { const a = document.activeElement; const cs = getComputedStyle(a); return { tag: a.tagName, text: a.textContent.trim().slice(0, 30), outline: `${cs.outlineWidth} ${cs.outlineStyle} ${cs.outlineColor}`, offset: cs.outlineOffset, bg: cs.backgroundColor, color: cs.color }; });
  out.viewTransition.push({ scheme, rules: await page.evaluate(() => { const res = []; const walk = (rules) => { for (const r of rules) { if (r.cssRules && !(r instanceof CSSStyleRule)) walk(r.cssRules); if (r instanceof CSSStyleRule && /view-transition/.test(r.selectorText)) res.push(r.cssText.slice(0, 300)); if (r instanceof CSSKeyframesRule) res.push(`@keyframes ${r.name}`); } }; for (const s of document.styleSheets) { try { walk(s.cssRules); } catch {} } return res; }) });
  await ctx.close();
}

// 4. Reduced motion: how many animations run on home.
for (const reduce of [false, true]) {
  const { ctx, page } = await open("/", 1440, { reduce });
  out.reduced[reduce ? "reduce" : "normal"] = await page.evaluate(() => document.getAnimations().length);
  await ctx.close();
}
writeFileSync(`${OUT}/states.json`, JSON.stringify(out, null, 2));
console.log("ok", Object.keys(out.steps).join(","), "animations", JSON.stringify(out.reduced));
await browser.close();

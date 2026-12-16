// Measure workerd.dev computed styles for site/design/workerd.DESIGN.md.
// Runs ON the Boat (node 24 + puppeteer-core). Ordinary page loads, one at a time, generic UA.
// Usage: node measure.mjs <outDir>
// Output: <outDir>/raw/<page>__<viewport>__<scheme>.json (+ a fold PNG for orientation).
import { mkdirSync, writeFileSync } from "node:fs";
import puppeteer from "puppeteer-core";

const OUT = process.argv[2] ?? "out";
const BASE = "https://workerd.dev";
const PAGES = [
  { slug: "home", path: "/" },
  { slug: "docs-index", path: "/docs/" },
  { slug: "docs-service", path: "/docs/services/durable-objects/" },
  { slug: "docs-table", path: "/docs/cloudflare-compat/" },
  { slug: "404", path: "/no-such-page-design-probe" },
];
const VIEWPORTS = [
  { name: "1440", width: 1440, height: 900, dsf: 1, mobile: false },
  { name: "390", width: 390, height: 844, dsf: 2, mobile: true },
];
const SCHEMES = ["light", "dark"];

mkdirSync(`${OUT}/raw`, { recursive: true });
const browser = await puppeteer.launch({
  executablePath: "/usr/bin/google-chrome",
  headless: true,
  args: ["--no-sandbox", "--disable-dev-shm-usage", "--hide-scrollbars", "--font-render-hinting=none", "--disable-gpu"],
  protocolTimeout: 180_000,
});
const ua = (await browser.userAgent()).replace("HeadlessChrome", "Chrome");

// Everything below runs in the page.
const collect = () => {
  const px = (v) => v;
  const PROPS = [
    "display", "position", "font-family", "font-size", "font-weight", "line-height", "letter-spacing", "text-transform",
    "font-variant-numeric", "font-feature-settings", "color", "background-color", "background-image", "opacity",
    "border-top-width", "border-right-width", "border-bottom-width", "border-left-width",
    "border-top-style", "border-right-style", "border-bottom-style", "border-left-style",
    "border-top-color", "border-right-color", "border-bottom-color", "border-left-color",
    "border-top-left-radius", "border-top-right-radius", "border-bottom-left-radius", "border-bottom-right-radius",
    "box-shadow", "outline-style", "outline-width", "outline-color", "outline-offset",
    "padding-top", "padding-right", "padding-bottom", "padding-left",
    "margin-top", "margin-right", "margin-bottom", "margin-left", "row-gap", "column-gap",
    "text-decoration-line", "text-decoration-style", "text-decoration-color", "text-decoration-thickness", "text-underline-offset",
    "transition-property", "transition-duration", "transition-timing-function", "transition-delay",
    "animation-name", "animation-duration", "animation-timing-function", "animation-iteration-count",
    "max-width", "grid-template-columns", "white-space", "text-overflow", "overflow-x", "cursor",
  ];
  const pathOf = (el) => {
    const parts = [];
    for (let e = el, i = 0; e && e !== document.body && i < 4; e = e.parentElement, i++) {
      const cls = (typeof e.className === "string" ? e.className : e.getAttribute("class") ?? "").trim().split(/\s+/).filter(Boolean).slice(0, 2);
      parts.unshift(e.tagName.toLowerCase() + (e.id ? `#${e.id}` : "") + cls.map((c) => `.${c}`).join(""));
    }
    return parts.join(" > ");
  };
  const ownText = (el) => [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join("").replace(/\s+/g, " ").trim();
  const elements = [];
  for (const el of document.querySelectorAll("body *")) {
    if (el.closest("script,style,template,noscript")) continue;
    const cs = getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden") continue;
    const r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) continue;
    const style = {};
    for (const p of PROPS) style[p] = cs.getPropertyValue(p);
    elements.push({
      path: pathOf(el), tag: el.tagName.toLowerCase(), role: el.getAttribute("role"),
      inHeader: !!el.closest("header"), inFooter: !!el.closest("footer"), inMain: !!el.closest("main"),
      rect: { x: Math.round(r.x), y: Math.round(r.y + scrollY), w: Math.round(r.width), h: Math.round(r.height) },
      text: ownText(el).slice(0, 80), interactive: el.matches("a[href],button,input,select,textarea,summary,[tabindex]:not([tabindex='-1'])"),
      srOnly: r.width <= 1 && r.height <= 1,
      style,
    });
  }
  // Custom properties and at-rules from same-origin sheets.
  const vars = [];
  const media = new Set();
  const keyframes = new Set();
  const motionDecls = [];
  const walk = (rules, cond) => {
    for (const rule of rules) {
      if (rule instanceof CSSMediaRule) { media.add(rule.conditionText); walk(rule.cssRules, rule.conditionText); continue; }
      if (rule instanceof CSSSupportsRule || (globalThis.CSSLayerBlockRule && rule instanceof CSSLayerBlockRule) || (globalThis.CSSContainerRule && rule instanceof CSSContainerRule)) { walk(rule.cssRules, cond); continue; }
      if (rule instanceof CSSKeyframesRule) { keyframes.add(rule.name); continue; }
      if (rule instanceof CSSStyleRule) {
        const decl = {};
        for (const name of rule.style) if (name.startsWith("--")) decl[name] = rule.style.getPropertyValue(name).trim();
        if (Object.keys(decl).length) vars.push({ selector: rule.selectorText, media: cond ?? null, decl });
        for (const p of ["transition", "transition-duration", "animation", "animation-duration"]) {
          const v = rule.style.getPropertyValue(p);
          if (v) motionDecls.push({ selector: rule.selectorText, media: cond ?? null, prop: p, value: v });
        }
        if (rule.cssRules?.length) walk(rule.cssRules, cond);
      }
    }
  };
  const sheets = [];
  for (const s of document.styleSheets) {
    let rules;
    try { rules = s.cssRules; } catch (e) { sheets.push({ href: s.href, error: String(e) }); continue; }
    sheets.push({ href: s.href, rules: rules.length });
    walk(rules, null);
  }
  const root = getComputedStyle(document.documentElement);
  return {
    url: location.href, title: document.title, docHeight: document.documentElement.scrollHeight,
    htmlAttrs: Object.fromEntries([...document.documentElement.attributes].map((a) => [a.name, a.value])),
    rootBg: root.backgroundColor, bodyBg: getComputedStyle(document.body).backgroundColor,
    colorScheme: root.colorScheme,
    fonts: [...document.fonts].map((f) => ({ family: f.family, weight: f.weight, style: f.style, status: f.status })),
    sheets, vars, media: [...media], keyframes: [...keyframes], motionDecls,
    animations: document.getAnimations().length,
    elements,
  };
};

const results = [];
for (const pg of PAGES) for (const vp of VIEWPORTS) for (const scheme of SCHEMES) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setUserAgent(ua);
  await page.setViewport({ width: vp.width, height: vp.height, deviceScaleFactor: vp.dsf, isMobile: vp.mobile, hasTouch: vp.mobile });
  await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: scheme }]);
  const resp = await page.goto(BASE + pg.path, { waitUntil: "networkidle0", timeout: 60_000 });
  await page.evaluate(() => document.fonts.ready);
  await new Promise((r) => setTimeout(r, 1200));
  const data = await page.evaluate(collect);
  const name = `${pg.slug}__${vp.name}__${scheme}`;
  writeFileSync(`${OUT}/raw/${name}.json`, JSON.stringify({ page: pg, viewport: vp, scheme, status: resp?.status() ?? null, measuredAt: new Date().toISOString(), userAgent: ua, ...data }));
  await page.screenshot({ path: `${OUT}/raw/${name}__fold.png` });
  console.log(`${name}: status ${resp?.status()} elements ${data.elements.length} height ${data.docHeight} bg ${data.rootBg}/${data.bodyBg}`);
  results.push(name);
  await ctx.close();
}
writeFileSync(`${OUT}/raw/INDEX.json`, JSON.stringify({ base: BASE, userAgent: ua, browser: await browser.version(), runs: results }, null, 2));
await browser.close();

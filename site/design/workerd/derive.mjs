// Derive the scales of workerd.dev from measure.mjs raw output. Run: bun derive.mjs [outDir]
// Writes <outDir>/summary.md (human) and <outDir>/summary.json (machine).
import { readdirSync, readFileSync, writeFileSync } from "node:fs";

const OUT = process.argv[2] ?? "/tmp/site-visual-review/design/out";
const files = readdirSync(`${OUT}/raw`).filter((f) => f.endsWith(".json") && f !== "INDEX.json");
const runs = files.map((f) => JSON.parse(readFileSync(`${OUT}/raw/${f}`, "utf8")));

const rgbToHex = (v) => {
  const m = /^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)$/.exec(v);
  if (!m) return v;
  const a = m[4] === undefined ? 1 : Number(m[4]);
  if (a === 0) return "transparent";
  const hex = "#" + [m[1], m[2], m[3]].map((n) => Number(n).toString(16).padStart(2, "0")).join("");
  return a === 1 ? hex : `${hex}@${a}`;
};
const fam = (f) => f.split(",")[0].replace(/["']/g, "").trim();
const inc = (map, key, ex) => { const e = map.get(key) ?? { n: 0, ex: new Set() }; e.n++; if (ex && e.ex.size < 4) e.ex.add(ex); map.set(key, e); };
const table = (map, head, limit = 60) =>
  `| ${head} | count | examples |\n|---|---|---|\n` +
  [...map].sort((a, b) => b[1].n - a[1].n).slice(0, limit).map(([k, v]) => `| \`${k}\` | ${v.n} | ${[...v.ex].map((x) => `\`${x}\``).join("<br>")} |`).join("\n");

const groups = { home: ["home"], docs: ["docs-index", "docs-service", "docs-table"], "404": ["404"] };
let md = `# workerd.dev, measured\n\nSource: ${runs[0].userAgent}. Pages: ${[...new Set(runs.map((r) => r.page.path))].join(", ")}.\n\n`;
const json = {};
for (const [gname, slugs] of Object.entries(groups)) for (const vp of ["1440", "390"]) for (const scheme of ["light", "dark"]) {
  const rs = runs.filter((r) => slugs.includes(r.page.slug) && r.viewport.name === vp && r.scheme === scheme);
  if (!rs.length) continue;
  const type = new Map(), color = new Map(), bg = new Map(), border = new Map(), radius = new Map(), shadow = new Map();
  const space = new Map(), trans = new Map(), anim = new Map(), deco = new Map(), outline = new Map();
  for (const r of rs) for (const e of r.elements) {
    const s = e.style;
    const label = e.path.split(" > ").slice(-2).join(" > ");
    if (e.text && !e.srOnly) inc(type, `${fam(s["font-family"])} ${s["font-size"]}/${s["line-height"]} w${s["font-weight"]} ls${s["letter-spacing"]} ${s["text-transform"]}`, `${label} "${e.text.slice(0, 24)}"`);
    if (e.text && !e.srOnly) inc(color, rgbToHex(s.color), label);
    const b = rgbToHex(s["background-color"]); if (b !== "transparent") inc(bg, b, label);
    for (const side of ["top", "right", "bottom", "left"]) {
      const w = s[`border-${side}-width`], st = s[`border-${side}-style`];
      if (st !== "none" && w !== "0px") inc(border, `${w} ${st} ${rgbToHex(s[`border-${side}-color`])}`, `${label} (${side})`);
    }
    const rad = [s["border-top-left-radius"], s["border-top-right-radius"], s["border-bottom-right-radius"], s["border-bottom-left-radius"]];
    if (rad.some((x) => x !== "0px")) inc(radius, rad.join(" "), label);
    if (s["box-shadow"] !== "none") inc(shadow, s["box-shadow"].replace(/rgba?\([^)]*\)/g, rgbToHex), label);
    for (const p of ["padding-top", "padding-right", "padding-bottom", "padding-left", "margin-top", "margin-bottom", "row-gap", "column-gap"]) {
      const v = s[p]; if (v && v !== "0px" && v !== "normal" && v !== "auto") inc(space, `${p.replace(/-(top|right|bottom|left)$/, "")} ${v}`, label);
    }
    if (s["transition-duration"] !== "0s") inc(trans, `${s["transition-property"]} ${s["transition-duration"]} ${s["transition-timing-function"]} delay ${s["transition-delay"]}`, label);
    if (s["animation-name"] !== "none") inc(anim, `${s["animation-name"]} ${s["animation-duration"]} ${s["animation-timing-function"]} x${s["animation-iteration-count"]}`, label);
    if (s["text-decoration-line"] !== "none") inc(deco, `${s["text-decoration-line"]} ${s["text-decoration-style"]} ${rgbToHex(s["text-decoration-color"])} ${s["text-decoration-thickness"]} off ${s["text-underline-offset"]}`, label);
    if (s["outline-style"] !== "none") inc(outline, `${s["outline-width"]} ${s["outline-style"]} ${rgbToHex(s["outline-color"])} off ${s["outline-offset"]}`, label);
  }
  // Header / first-section census (home and docs at this viewport).
  const census = rs.map((r) => {
    const hdr = r.elements.filter((e) => e.inHeader);
    const header = { height: Math.max(0, ...hdr.filter((e) => e.tag === "header").map((e) => e.rect.h)), interactive: hdr.filter((e) => e.interactive && !e.srOnly).length, textNodes: hdr.filter((e) => e.text && !e.srOnly).length };
    const h1 = r.elements.find((e) => e.tag === "h1");
    return { page: r.page.slug, docHeight: r.docHeight, header, h1: h1 ? { text: h1.text, size: h1.style["font-size"], lh: h1.style["line-height"], y: h1.rect.y } : null, animations: r.animations, media: r.media, keyframes: r.keyframes.length, colorScheme: r.colorScheme, htmlAttrs: r.htmlAttrs, fonts: [...new Set(r.fonts.filter((f) => f.status === "loaded").map((f) => `${f.family} ${f.weight}`))] };
  });
  const key = `${gname}__${vp}__${scheme}`;
  json[key] = { census, type: Object.fromEntries([...type].map(([k, v]) => [k, v.n])), color: Object.fromEntries([...color].map(([k, v]) => [k, v.n])), bg: Object.fromEntries([...bg].map(([k, v]) => [k, v.n])), border: Object.fromEntries([...border].map(([k, v]) => [k, v.n])), radius: Object.fromEntries([...radius].map(([k, v]) => [k, v.n])), shadow: Object.fromEntries([...shadow].map(([k, v]) => [k, v.n])), space: Object.fromEntries([...space].map(([k, v]) => [k, v.n])), trans: Object.fromEntries([...trans].map(([k, v]) => [k, v.n])), anim: Object.fromEntries([...anim].map(([k, v]) => [k, v.n])), deco: Object.fromEntries([...deco].map(([k, v]) => [k, v.n])), outline: Object.fromEntries([...outline].map(([k, v]) => [k, v.n])) };
  md += `## ${key}\n\nCensus: \`${JSON.stringify(census)}\`\n\n### Type (family size/lh weight tracking transform)\n${table(type, "type")}\n\n### Text colour\n${table(color, "color")}\n\n### Backgrounds\n${table(bg, "bg")}\n\n### Borders\n${table(border, "border")}\n\n### Radii\n${table(radius, "radius")}\n\n### Shadows\n${table(shadow, "shadow")}\n\n### Spacing\n${table(space, "spacing", 80)}\n\n### Transitions\n${table(trans, "transition")}\n\n### Animations\n${table(anim, "animation")}\n\n### Text decoration\n${table(deco, "decoration")}\n\n### Outlines\n${table(outline, "outline")}\n\n`;
}
// Custom properties, once per page group (light, 1440) and the dark override.
for (const slug of ["home", "docs-index", "404"]) for (const scheme of ["light", "dark"]) {
  const r = runs.find((x) => x.page.slug === slug && x.viewport.name === "1440" && x.scheme === scheme);
  const wd = r.vars.filter((v) => Object.keys(v.decl).some((k) => k.startsWith("--wd-") || k.startsWith("--nb-") || k.startsWith("--color") || k.startsWith("--shiki")));
  md += `## custom properties: ${slug} ${scheme}\n\n\`\`\`\n${wd.map((v) => `${v.selector}${v.media ? ` @media ${v.media}` : ""} { ${Object.entries(v.decl).map(([k, x]) => `${k}: ${x}`).join("; ")} }`).join("\n").slice(0, 20000)}\n\`\`\`\n\nmotion decls:\n\`\`\`\n${r.motionDecls.map((m) => `${m.selector}${m.media ? ` @media ${m.media}` : ""} { ${m.prop}: ${m.value} }`).join("\n").slice(0, 6000)}\n\`\`\`\n\n`;
}
writeFileSync(`${OUT}/summary.md`, md);
writeFileSync(`${OUT}/summary.json`, JSON.stringify(json, null, 1));
console.log(`summary: ${md.length} chars, ${Object.keys(json).length} groups`);

/**
 * The ui kit: escaping, one markup through two renderers (toHtml and Foldkit's
 * real HtmlBuilder), accessible names, and lossless highlighting.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";

import { inertHtml } from "foldkit/html";

import { FACTS } from "../facts.ts";
import { edgeShellTree, errorTree, loadingTree, notFoundTree, shellDrawerTree, shellFooterTree, shellHeaderTree } from "../layout.ts";
import {
  actions,
  barTable,
  button,
  callout,
  cell,
  cellRow,
  checkbox,
  code,
  codeBlock,
  col,
  commandRow,
  copyButton,
  details,
  flow,
  heading,
  inkCell,
  input,
  kbd,
  label,
  lead,
  link,
  liveRegion,
  platePlaceholder,
  points,
  prose,
  radio,
  range,
  ruledList,
  select,
  skipLink,
  small,
  srOnly,
  stack,
  table,
  tabs,
  tag,
  terminalBlock,
  tlaPlus,
  withTlaPlus,
} from "./components.ts";
import { toFoldkit } from "./foldkit.ts";
import { LANGS, highlightLines, langFromFence, tokenize, type Lang } from "./highlight.ts";
import { el, resolveAttributes, text, textOf, toHtml, trusted, walk, type UiElement, type UiNode } from "./tree.ts";

const LEASE_TLA = readFileSync("/tmp/tiger-site-redesign/research/illustration-material/lease/buggy.tla", "utf8");

// ---------------------------------------------------------------------------------------------
// Every component, with realistic content
// ---------------------------------------------------------------------------------------------

const route = { _tag: "Home" } as const;

const SAMPLES: ReadonlyArray<readonly [string, UiElement]> = [
  ["cell", cell({ as: "section", labelledBy: "h-spec", tone: "panel", pad: "tight", id: "spec" }, [heading(2, ["A spec is the steps and the rule."], { id: "h-spec" })])],
  ["inkCell", inkCell({ as: "section", labelledBy: "h-close" }, [heading(2, ["Start with a spec that already has a bug in it."], { id: "h-close" })])],
  ["cellRow", cellRow([cell({ span: 6 }, ["left"]), cell({ span: 6, tone: "panel" }, ["right"])])],
  ["cellRow quad", cellRow([cell({}, ["a"]), cell({}, ["b"]), cell({}, ["c"]), cell({}, ["d"])], { quad: true })],
  ["col + flow + stack", col(1, 6, [flow([label(["TLA+ model checker"]), heading(1, ["The fastest TLA+ model checker."], { size: "display", second: "One binary, no Java." }), lead(["You write the steps.", el("strong", {}, ["ttla"])]), stack(2, ["x"])])])],
  ["actions + button", actions([button({ label: "Open the playground", variant: "solid", href: "/playground" }), button({ label: "Read the docs", variant: "line", on: ["open-docs", ""] })])],
  ["link external", link({ href: FACTS.repo.releasesUrl, label: "Releases" })],
  ["link internal current", link({ href: "/docs", label: "Docs", current: true })],
  ["link download (name)", link({ href: "/specs/Oversell.tla", label: "Oversell.tla", download: "Oversell.tla" })],
  ["link download (true)", link({ href: "/specs/Oversell.cfg", label: "Oversell.cfg", download: true })],
  ["tlaPlus", el("p", {}, withTlaPlus("The TLA⁺ Arena is an independent benchmark."))],
  ["commandRow", commandRow({ command: FACTS.install.unix })],
  ["copyButton", copyButton({ text: "a<b>&\"c", label: "Copy a" })],
  ["codeBlock", codeBlock({ title: "Lease.tla", code: LEASE_TLA, lang: "tla", numbered: true, marks: [3], violated: [{ line: 38, note: "violated" }] })],
  ["terminalBlock", terminalBlock({ command: "ttla -workers auto --diff-trace Lease.tla", output: "Error: Invariant NoStaleWrite is violated.\n12", violated: [{ line: 1 }] })],
  ["table scroll", table({ caption: "TLA⁺ Arena", head: ["Checker", "CPU time"], rows: [["ttla", "83.7 s"], ["TLC", "2,379.1 s"]], numeric: [1], mobile: "scroll" })],
  ["table stack", table({ caption: "Other commands", captionHidden: true, head: ["Command", "What it does"], rows: [[[code("ttla lsp")], "Language server."]], mobile: "stack" })],
  ["barTable", barTable({ caption: "CPU time on the same models. A shorter bar is less time.", nameHeader: "Checker", valueHeader: "CPU time", rows: FACTS.arena.checkers.map((c) => ({ name: c.name, value: c.cpuSeconds, valueText: `${c.cpuSeconds} s`, ours: c.id === "ttla" })) })],
  ["points", points([{ lead: "Every state once.", body: "Each new state gets a 128-bit fingerprint." }])],
  ["ruledList", ruledList([["macOS and Linux", commandRow({ command: FACTS.install.unix })]])],
  ["tags", el("div", {}, [tag("Checked"), tag("Violated", "violated"), tag("Passed", "pass")])],
  ["label/small/kbd/code", el("div", {}, [label(["Fig 1"], { tone: "ink" }), small(["Exit code 12."]), kbd("⌘K"), code("ttla")])],
  ["prose", prose([el("p", {}, ["Text ", code("x")])])],
  ["skipLink", skipLink()],
  ["srOnly", srOnly(["hidden"])],
  ["liveRegion", liveRegion({ id: "ui-status" })],
  ["platePlaceholder", platePlaceholder({ fig: "Fig 1", title: "Lease, stalled holder", viewBox: "0 0 640 420", hint: "Use the buttons to step", readout: "step 8 of 8", stepText: "Step 8 of 8", caption: "Node 1 writes late.", keys: ["Lit: the storage"] })],
  ["input", input({ id: "q", label: "Spec name", hint: "A .tla file", error: "Not a module name.", value: "Lease", placeholder: "Spec.tla" })],
  ["input disabled", input({ id: "q2", label: "Workers", disabled: true, value: "auto", mono: true })],
  ["select", select({ id: "preset", label: "Preset", value: "lease", options: [{ value: "lease", label: "Lease" }, { value: "oversell", label: "Oversell" }] })],
  ["checkbox", checkbox({ id: "fix", label: "With a fencing token", checked: true })],
  ["radio", radio({ name: "variant", legend: "Variant", value: "a", options: [{ id: "va", value: "a", label: "As written" }, { id: "vb", value: "b", label: "With the fix", disabled: true }] })],
  ["range", range({ id: "step", label: "Step", min: 1, max: 8, value: 8 })],
  ["details", details({ summary: "On this page", open: true }, [el("p", {}, ["Contents"])])],
  ["tabs static", tabs({ id: "files", label: "Spec files", selected: "tla", items: [{ id: "tla", label: "Lease.tla", panel: ["a"] }, { id: "cfg", label: "Lease.cfg", panel: ["b"] }] })],
  ["tabs with headings", tabs({ id: "files2", label: "Spec files", selected: "cfg", headingLevel: 3, items: [{ id: "tla", label: "Oversell.tla", panel: ["a"] }, { id: "cfg", label: "Oversell.cfg", panel: ["b"] }] })],
  ["callout", callout({ label: "Tip", tone: "tip" }, [el("p", {}, ["x"]), el("ul", {}, [el("li", {}, ["y"])])])],
  ["text buttons", actions([button({ label: "Copy page as Markdown", variant: "text", on: ["copy-page", ""] }), button({ label: "View Markdown", variant: "text", href: "/docs/a.md" })])],
  ["br hr blockquote", el("div", {}, [el("p", {}, ["a", el("br"), "b"]), el("hr"), el("blockquote", {}, [el("p", {}, ["q"])])])],
  ["table head markup", table({ caption: "Flags", head: [[code("--flag")], "Meaning"], rows: [["-workers", [code("auto"), " or n"]]], mobile: "stack" })],
  ["tabs equal height", tabs({ id: "inst", label: "Install", selected: "mac", equalHeight: true, items: [{ id: "mac", label: "macOS", panel: ["a"] }, { id: "win", label: "Windows", panel: ["b", "c"] }] })],
  ["tabs managed", tabs({ id: "pane", label: "Panes", selected: "spec", action: (id) => ["pane", id], items: [{ id: "spec", label: "Spec", panel: ["a"] }, { id: "cfg", label: "Config", panel: ["b"] }] })],
  ["trusted inner", el("div", { class: "fig-host", "data-mount": "figure:lease", key: "lease", inner: trusted("<svg><path d='M0 0'/></svg>") })],
  ["shell header (client)", shellHeaderTree({ route, interactive: true, theme: "dark", keyHint: "⌘K", drawerOpen: false })],
  ["code long (pieces + wbr)", el("p", {}, [code("ttla check --config=Oversell.cfg examples/Oversell.tla")])],
  ["commandRow PowerShell + URL", commandRow({ command: "irm https://tiger-tla.dev/install.ps1 | iex", prompt: "PS>" })],
  ["checkbox describedBy", checkbox({ id: "dt2", label: [code("--diff-trace")], checked: true, describedBy: ["dt2-hint", "dt2-error"] })],
  ["input hints", el("input", { class: "ui-input", type: "text", "aria-label": "Answer", autocapitalize: "off", autocorrect: "off", enterkeyhint: "go", spellcheck: "false" })],
  ["codeBlock excerpt untitled", codeBlock({ title: "Oversell.tla", code: "a\nb\nc\nd", lang: "tla", numbered: true, showTitle: false, ranges: [[1, 1], [3, 4]], marks: [3] })],
  ["button disabled", button({ label: "Check", variant: "solid", disabled: true, describedBy: ["why"] })],
  ["table stack labels", table({ caption: "Exit codes", head: ["Code", "Name", "Meaning"], rows: [["12", [code("violation")], "An invariant failed."]], numeric: [0], mobile: "stack" })],
  ["shell header (worker)", shellHeaderTree({ route: { _tag: "DocsIndex" }, interactive: false })],
  ["shell drawer", shellDrawerTree({ route: { _tag: "LearnIndex" }, theme: "light" })],
  ["shell footer", shellFooterTree()],
  ["404", notFoundTree("/no/such/<page>")],
  ["loading", loadingTree()],
  ["edge shell", edgeShellTree({ _tag: "NotFound", path: "/x" }, [notFoundTree("/x")])],
  ["error", errorTree("The docs page could not be loaded.", "TypeError: x")],
];

// ---------------------------------------------------------------------------------------------
// A DOM-free walk of Foldkit's real vnodes, normalised to the attribute names of tree.ts
// ---------------------------------------------------------------------------------------------

interface Shape {
  readonly tag: string;
  readonly attrs: Readonly<Record<string, string>>;
  readonly children: ReadonlyArray<Shape | string>;
}

const PROP_TO_ATTR: Readonly<Record<string, string>> = {
  id: "id", href: "href", title: "title", lang: "lang", tabIndex: "tabindex", type: "type", htmlFor: "for", hidden: "hidden",
  open: "open", dateTime: "datetime", colSpan: "colspan", target: "target", rel: "rel", name: "name", value: "value",
  placeholder: "placeholder", checked: "checked", selected: "selected", disabled: "disabled", required: "required",
  readOnly: "readonly", min: "min", max: "max", step: "step", autocomplete: "autocomplete", spellcheck: "spellcheck",
  inert: "inert", autocapitalize: "autocapitalize",
};

interface VNodeLike {
  readonly sel?: string;
  readonly text?: string;
  readonly data?: {
    readonly class?: Record<string, boolean>;
    readonly props?: Record<string, unknown>;
    readonly attrs?: Record<string, string>;
    readonly style?: Record<string, string>;
    readonly props_innerHTML?: string;
  };
  readonly children?: ReadonlyArray<VNodeLike | string>;
}

const fromVNode = (node: VNodeLike | string): Shape | string => {
  if (typeof node === "string") return node;
  if (node.sel === undefined) return node.text ?? "";
  const attrs: Record<string, string> = {};
  const classes = Object.entries(node.data?.class ?? {}).filter(([, on]) => on).map(([name]) => name);
  if (classes.length > 0) attrs.class = classes.join(" ");
  for (const [prop, value] of Object.entries(node.data?.props ?? {})) {
    if (prop === "innerHTML") {
      attrs["(inner)"] = String(value);
      continue;
    }
    const name = PROP_TO_ATTR[prop];
    if (name === undefined) throw new Error(`unmapped Foldkit prop ${prop} on <${node.sel}>`);
    if (value === true) attrs[name] = "";
    else if (value !== false && value !== undefined) attrs[name] = String(value);
  }
  for (const [name, value] of Object.entries(node.data?.attrs ?? {})) attrs[name] = String(value);
  const style = node.data?.style;
  if (style !== undefined && Object.keys(style).length > 0) {
    attrs.style = Object.entries(style).map(([k, v]) => `${k}:${v}`).join(";");
  }
  const children = (node.children ?? []).map(fromVNode).filter((child) => child !== "");
  if (node.text !== undefined && node.text !== "") children.push(node.text);
  return { tag: node.sel.split(/[#.]/)[0] ?? node.sel, attrs, children };
};

const fromTree = (node: UiNode): Shape | string => {
  if (node.kind === "text") return node.text;
  const attrs: Record<string, string> = {};
  for (const attr of resolveAttributes(node)) attrs[attr.name] = attr.value === true ? "" : attr.value;
  if (node.attrs.inner !== undefined) attrs["(inner)"] = node.attrs.inner.html;
  return { tag: node.tag, attrs, children: node.children.map(fromTree).filter((child) => child !== "") };
};

const anyMessage = (name: string, arg: string): never => ({ _tag: "Probe", name, arg }) as never;
const mountProbe = (): never => inertHtml.DataAttribute("probe-mounted", "yes") as never;

const renderFoldkit = (node: UiElement): Shape | string =>
  fromVNode(toFoldkit(inertHtml, node, { action: anyMessage, mount: () => null }) as VNodeLike | string);

// ---------------------------------------------------------------------------------------------

describe("toHtml", () => {
  test("escapes text and attribute values", () => {
    const node = el("a", { href: "/q?a=1&b=<2>", title: 'say "hi" & <bye>' }, ["<script>alert(1)</script> & done"]);
    expect(toHtml(node)).toBe(
      '<a href="/q?a=1&amp;b=&lt;2&gt;" title="say &quot;hi&quot; &amp; &lt;bye&gt;">&lt;script&gt;alert(1)&lt;/script&gt; &amp; done</a>',
    );
  });

  test("renders actions, vars, booleans and void elements", () => {
    expect(toHtml(el("button", { type: "button", on: { click: ["copy", 'a"b'] } }, ["Copy"]))).toBe(
      '<button type="button" data-action="copy" data-action-arg="a&quot;b">Copy</button>',
    );
    expect(toHtml(el("pre", { vars: { "--lines": "30" } }))).toBe('<pre style="--lines:30"></pre>');
    expect(toHtml(el("input", { type: "checkbox", checked: true, disabled: false }))).toBe('<input type="checkbox" checked>');
    expect(toHtml(el("details", { open: true, hidden: false }, ["x"]))).toBe("<details open>x</details>");
  });

  test("emits trusted markup verbatim and nothing else unescaped", () => {
    expect(toHtml(el("div", { inner: trusted("<svg><path d='M0 0'/></svg>") }))).toBe("<div><svg><path d='M0 0'/></svg></div>");
    expect(toHtml(text("<b>"))).toBe("&lt;b&gt;");
  });

  test("refuses unknown attributes, script URLs, hand-written actions and misplaced SVG attributes", () => {
    expect(() => el("div", { onclick: "x" } as never)).toThrow(/unknown attribute/);
    expect(() => el("a", { href: " javascript:alert(1)" })).toThrow(/script scheme/);
    expect(() => el("button", { "data-action": "copy" })).toThrow(/data-action directly/);
    expect(() => el("div", { d: "M0 0" })).toThrow(/SVG attribute/);
    expect(() => el("input", {}, ["child"])).toThrow(/void element/);
    expect(() => el("pre", { vars: { "--Bad Name": "1" } as never })).toThrow(/custom property/);
  });
});

describe("toHtml and toFoldkit agree", () => {
  for (const [name, node] of SAMPLES) {
    test(name, () => {
      expect(renderFoldkit(node)).toEqual(fromTree(node));
    });
  }

  test("a mount host gets the page's mount attribute, and a host without a handler throws", () => {
    const host = el("div", { "data-mount": "figure:lease", key: "lease" });
    const out = toFoldkit(inertHtml, host, { mount: mountProbe }) as VNodeLike;
    expect(out.data?.attrs?.["data-probe-mounted"]).toBe("yes");
    expect(() => toFoldkit(inertHtml, host)).toThrow(/mount handler/);
    expect(() => toFoldkit(inertHtml, el("div", { "data-mount": "x" }), { mount: () => null })).toThrow(/needs a key/);
  });

  test("a non-behaviour action needs a handler; behaviour actions do not", () => {
    expect(() => toFoldkit(inertHtml, button({ label: "Go", variant: "solid", on: ["go", ""] }))).toThrow(/no action handler/);
    expect(() => toFoldkit(inertHtml, copyButton({ text: "x", label: "Copy x" }))).not.toThrow();
  });
});

// ---------------------------------------------------------------------------------------------
// Accessible names
// ---------------------------------------------------------------------------------------------

const visibleText = (node: UiNode): string => {
  if (node.kind === "text") return node.text;
  if (node.attrs["aria-hidden"] === "true" || node.tag === "svg") return "";
  return node.children.map(visibleText).join("");
};

const isInteractive = (node: UiElement): boolean =>
  (node.tag === "a" && node.attrs.href !== undefined) ||
  node.tag === "button" ||
  node.tag === "input" ||
  node.tag === "select" ||
  node.tag === "summary" ||
  node.attrs.tabindex === 0 ||
  node.attrs.role === "tab" ||
  node.attrs.role === "region";

const accessibleName = (node: UiElement, root: UiNode): string => {
  const ariaLabel = node.attrs["aria-label"];
  if (ariaLabel !== undefined) return ariaLabel;
  const labelledBy = node.attrs["aria-labelledby"];
  const byId = (id: string): UiElement | null => {
    let found: UiElement | null = null;
    walk(root, (n) => {
      if (n.kind === "el" && n.attrs.id === id) found = n;
    });
    return found;
  };
  if (labelledBy !== undefined) return labelledBy.split(" ").map((id) => { const target = byId(id); return target === null ? "" : visibleText(target); }).join(" ");
  if (node.attrs.id !== undefined) {
    let viaLabel = "";
    walk(root, (n, parent) => {
      if (n.kind === "el" && n.tag === "label" && n.attrs.for === node.attrs.id) viaLabel = visibleText(n);
      if (n === node && parent?.tag === "label") viaLabel = visibleText(parent);
    });
    if (viaLabel.trim() !== "") return viaLabel;
  }
  return visibleText(node) || node.attrs.title || "";
};

describe("every interactive element has an accessible name", () => {
  for (const [name, root] of SAMPLES) {
    test(name, () => {
      const missing: Array<string> = [];
      walk(root, (node) => {
        if (node.kind !== "el" || !isInteractive(node)) return;
        if (accessibleName(node, root).trim() === "") missing.push(toHtml(node).slice(0, 120));
      });
      expect(missing).toEqual([]);
    });
  }

  test("external links say so to screen readers unless the label does", () => {
    const releases = toHtml(link({ href: FACTS.repo.releasesUrl, label: "Releases" }));
    expect(releases).toContain('<span class="sr-only"> (external)</span>');
    expect(releases).toContain('aria-hidden="true"');
    expect(toHtml(link({ href: FACTS.repo.url, label: "GitHub", saysExternal: true }))).not.toContain("(external)");
    expect(toHtml(link({ href: "/docs", label: "Docs" }))).not.toContain("ui-ext");
  });

  test("the command row's prompt is hidden and not part of the copied text", () => {
    const row = commandRow({ command: FACTS.install.npx });
    const html = toHtml(row);
    expect(html).toContain('<span class="ui-cmd-prompt" aria-hidden="true">$</span>');
    expect(html).toContain(`data-action-arg="${FACTS.install.npx}"`);
    expect(html).toContain(`aria-label="Copy command: ${FACTS.install.npx}"`);
  });
});

// ---------------------------------------------------------------------------------------------
// Bar table
// ---------------------------------------------------------------------------------------------

describe("barTable", () => {
  const rows = FACTS.arena.checkers.map((c) => ({ name: c.name, value: c.cpuSeconds, valueText: `${c.cpuSeconds} s`, ours: c.id === "ttla" }));
  const node = barTable({ caption: "CPU time on the same models. A shorter bar is less time.", nameHeader: "Checker", valueHeader: "CPU time", rows });

  test("draws no numeral: every digit on the page is visually hidden text", () => {
    const drawn = (n: UiNode): string =>
      n.kind === "text" ? n.text : n.attrs.class === "sr-only" || n.tag === "caption" ? "" : n.children.map(drawn).join("");
    let tbody: UiElement | null = null;
    walk(node, (n) => {
      if (n.kind === "el" && n.tag === "tbody") tbody = n;
    });
    if (tbody === null) throw new Error("no tbody");
    expect(drawn(tbody)).not.toMatch(/\d/);
  });

  test("bar widths are shares of the largest value; the values are in the table as text", () => {
    const html = toHtml(node);
    const max = Math.max(...rows.map((r) => r.value));
    for (const row of rows) {
      expect(html).toContain(`--bar:${((row.value / max) * 100).toFixed(2)}%`);
      expect(html).toContain(`<span class="sr-only">${row.valueText}</span>`);
    }
    expect(html).toContain('--bar:100.00%');
    expect((html.match(/data-ours/g) ?? []).length).toBe(1);
  });

  test("refuses two rows marked ours, and an all-zero chart", () => {
    expect(() => barTable({ caption: "c", nameHeader: "n", valueHeader: "v", rows: [{ name: "a", value: 1, valueText: "1", ours: true }, { name: "b", value: 2, valueText: "2", ours: true }] })).toThrow(/more than one/);
    expect(() => barTable({ caption: "c", nameHeader: "n", valueHeader: "v", rows: [{ name: "a", value: 0, valueText: "0" }] })).toThrow(/every value is 0/);
  });
});

// ---------------------------------------------------------------------------------------------
// Shell
// ---------------------------------------------------------------------------------------------

// ---------------------------------------------------------------------------------------------
// Fixes from the first real page (home)
// ---------------------------------------------------------------------------------------------

describe("kit fixes", () => {
  const find = (root: UiNode, predicate: (node: UiElement) => boolean): ReadonlyArray<UiElement> => {
    const out: Array<UiElement> = [];
    walk(root, (node) => {
      if (node.kind === "el" && predicate(node)) out.push(node);
    });
    return out;
  };
  const hasClass = (node: UiElement, name: string): boolean => (node.attrs.class ?? "").split(" ").includes(name);

  test("a command breaks only between arguments, and its text is the command exactly", () => {
    const command = "npx tiger-tla  -workers auto --diff-trace https://example.com/a-very-long/path";
    const row = commandRow({ command });
    const [codeEl] = find(row, (n) => hasClass(n, "ui-cmd-text"));
    if (codeEl === undefined) throw new Error("no ui-cmd-text");
    expect(textOf(codeEl)).toBe(command);
    const args = find(codeEl, (n) => hasClass(n, "ui-cmd-arg")).map((n) => textOf(n));
    expect(args).toEqual(["npx", "tiger-tla", "-workers", "auto", "--diff-trace", "https://example.com/a-very-long/path"]);
    // Separators are plain text between the argument spans (wrap opportunities), never inside one.
    expect(codeEl.children.filter((c) => c.kind === "text").map((c) => (c.kind === "text" ? c.text : ""))).toEqual([" ", "  ", " ", " ", " "]);
  });

  test("a violated line keeps its code, then its note, in one row the width of the region", () => {
    const block = codeBlock({ title: "Oversell.tla", code: "a\nNoOversell == sold <= 1\nc", lang: "tla", numbered: true, violated: [{ line: 2, note: "Both paid. That is the bug." }] });
    const [line] = find(block, (n) => n.attrs["data-violated"] !== undefined);
    if (line === undefined) throw new Error("no violated line");
    const [row] = line.children.filter((c): c is UiElement => c.kind === "el");
    expect(row?.attrs.class).toBe("ui-code-vrow");
    const parts = (row?.children ?? []).filter((c): c is UiElement => c.kind === "el").map((c) => c.attrs.class);
    expect(parts).toEqual(["ui-code-src", "ui-code-flag"]);
    expect(textOf(line)).toBe("2NoOversell == sold <= 1Both paid. That is the bug.\n");
    expect(toHtml(block)).toContain("--ln-digits:1");
  });

  test("every tab panel starts with its title; headingLevel makes it a heading", () => {
    const plain = tabs({ id: "t", label: "Files", selected: "a", items: [{ id: "a", label: "A.tla", panel: ["x"] }, { id: "b", label: "A.cfg", panel: ["y"] }] });
    const titles = find(plain, (n) => hasClass(n, "ui-tabpanel-title"));
    expect(titles.map((n) => [n.tag, textOf(n)])).toEqual([["p", "A.tla"], ["p", "A.cfg"]]);
    const headed = tabs({ id: "t", label: "Files", selected: "a", headingLevel: 4, items: [{ id: "a", label: "A.tla", panel: ["x"] }] });
    expect(find(headed, (n) => hasClass(n, "ui-tabpanel-title"))[0]?.tag).toBe("h4");
  });

  test("regionLabel names a code or terminal region when two would share a name", () => {
    expect(toHtml(terminalBlock({ command: "ttla A.tla", output: "x", regionLabel: "What ttla printed" }))).toContain('aria-label="What ttla printed"');
    expect(toHtml(terminalBlock({ command: "ttla A.tla", output: "x" }))).toContain('aria-label="Output of ttla A.tla"');
    expect(toHtml(codeBlock({ title: "A.tla", code: "x", lang: "tla", regionLabel: "A.tla, fixed" }))).toContain('aria-label="A.tla, fixed"');
  });

  test("equalHeight is a class on the tabs; the default markup is unchanged", () => {
    const items = [{ id: "a", label: "A", panel: ["x"] }, { id: "b", label: "B", panel: ["y"] }];
    expect(toHtml(tabs({ id: "e", label: "L", selected: "a", items, equalHeight: true }))).toContain('class="ui-tabs ui-tabs--equal"');
    expect(toHtml(tabs({ id: "e", label: "L", selected: "a", items }))).toContain('<div class="ui-tabs" id="e"');
  });

  test("Downloads is in the nav and the footer, current on /downloads; phones keep Docs and Playground", () => {
    const header = toHtml(shellHeaderTree({ route: { _tag: "Downloads" }, interactive: false }));
    expect(header).toContain('<li class="site-nav-item--wide site-nav-item--downloads"><a class="site-nav-link" href="/downloads" aria-current="page">Downloads</a></li>');
    expect(header).toContain('<li class="site-nav-item--docs"><a class="site-nav-link" href="/docs">Docs</a></li>');
    expect(header).toContain('<li class="site-nav-item--playground">');
    expect(toHtml(shellHeaderTree({ route: { _tag: "Home" }, interactive: false }))).not.toContain('aria-current="page">Downloads');
    expect(toHtml(shellDrawerTree({ route: { _tag: "Downloads" }, theme: "light" }))).toContain('href="/downloads" aria-current="page"');
    expect(toHtml(shellFooterTree())).toContain('href="/downloads">Downloads</a>');
  });

  test("download renders bare or with a file name, and only on what the tree allows", () => {
    expect(toHtml(link({ href: "/specs/A.tla", label: "A.tla", download: true }))).toBe('<a class="ui-link" href="/specs/A.tla" download>A.tla</a>');
    expect(toHtml(el("a", { href: "/x", download: "x.tla" }, ["x"]))).toBe('<a href="/x" download="x.tla">x</a>');
    expect(toHtml(el("a", { href: "/x", download: false }, ["x"]))).toBe('<a href="/x">x</a>');
  });

  test("TLA⁺ is TLA with a real superscript plus, read as TLA+", () => {
    expect(toHtml(tlaPlus())).toBe('<span class="ui-tlaplus">TLA<sup>+</sup></span>');
    expect(textOf(el("p", {}, withTlaPlus("The TLA⁺ Arena, TLA⁺ again.")))).toBe("The TLA+ Arena, TLA+ again.");
    expect(withTlaPlus("no plus here")).toEqual(["no plus here"]);
    expect(toHtml(shellFooterTree())).toContain('<span class="ui-tlaplus">TLA<sup>+</sup></span> Arena');
    expect(toHtml(shellFooterTree())).not.toContain("⁺");
  });
});

describe("kit round 3", () => {
  const find = (root: UiNode, predicate: (node: UiElement) => boolean): ReadonlyArray<UiElement> => {
    const out: Array<UiElement> = [];
    walk(root, (node) => {
      if (node.kind === "el" && predicate(node)) out.push(node);
    });
    return out;
  };

  test("br and hr are void, blockquote escapes like any element", () => {
    expect(toHtml(el("p", {}, ["one", el("br"), "two"]))).toBe("<p>one<br>two</p>");
    expect(toHtml(el("hr", { class: "x" }))).toBe('<hr class="x">');
    expect(toHtml(el("blockquote", {}, [el("p", {}, ["<quoted> & said"])]))).toBe("<blockquote><p>&lt;quoted&gt; &amp; said</p></blockquote>");
    expect(() => el("br", {}, ["x"])).toThrow(/void element/);
    expect(() => el("hr", {}, ["x"])).toThrow(/void element/);
  });

  test("callout is the docs markup: a ruled note with its label word, tone as data-kind only", () => {
    expect(toHtml(callout({ label: "Warning", tone: "warning" }, [el("p", {}, ["A ", code("java"), " symlink."])]))).toBe(
      '<div class="ui-callout ui-flow" role="note" data-kind="warning"><p class="ui-label">Warning</p><p>A <code class="ui-inline-code">java</code> symlink.</p></div>',
    );
    expect(toHtml(callout({ label: "Note" }, ["x"]))).toContain('data-kind="note"');
  });

  test("a text button is a quiet ui-btn: a button or a link, same attributes", () => {
    expect(toHtml(button({ label: "Copy page as Markdown", variant: "text", on: ["copy-page", ""] }))).toBe(
      '<button class="ui-btn ui-btn--text" type="button" data-action="copy-page" data-action-arg="">Copy page as Markdown</button>',
    );
    expect(toHtml(button({ label: "View Markdown", variant: "text", href: "/docs/x.md" }))).toBe('<a class="ui-btn ui-btn--text" href="/docs/x.md">View Markdown</a>');
  });

  test("table heads take markup; a stacked cell's label is the head's text", () => {
    const t = table({ caption: "Flags", head: [[code("--flag")], "What it does", "Use instead"], rows: [["-workers", [code("auto"), " or a number"], ""]], mobile: "stack" });
    expect(toHtml(t)).toContain('<th role="columnheader" scope="col"><code class="ui-inline-code">--flag</code></th>');
    const cells = find(t, (n) => n.tag === "td" || (n.tag === "th" && n.attrs.scope === "row"));
    // Round 4: the first cell is the row's title and prints no label.
    expect(cells.map((n) => n.attrs["data-label"])).toEqual([undefined, "What it does", "Use instead"]);
    // The empty cell has no children (tokens.css hides it, label included, when stacked).
    expect(cells[2]?.children).toEqual([]);
  });

  test("points leads and checkbox labels take markup", () => {
    expect(toHtml(points([{ lead: [code("-workers"), "."], body: "How many threads." }]))).toContain('<strong class="ui-points-lead"><code class="ui-inline-code">-workers</code>.</strong>');
    expect(toHtml(checkbox({ id: "dt", label: [code("--diff-trace")], checked: false }))).toContain('<span class="ui-check-label"><code class="ui-inline-code">--diff-trace</code></span>');
  });

  test("withTlaPlus can also take a plain plus, never inside a longer word", () => {
    expect(textOf(el("p", {}, withTlaPlus("Learn TLA+ and TLA⁺", { plain: true })))).toBe("Learn TLA+ and TLA+");
    expect(find(el("p", {}, withTlaPlus("Learn TLA+ and TLA⁺", { plain: true })), (n) => n.attrs.class === "ui-tlaplus").length).toBe(2);
    expect(withTlaPlus("TLA++ is not TLA+")).toEqual(["TLA++ is not TLA+"]);
    expect(find(el("p", {}, withTlaPlus("TLA++ x", { plain: true })), (n) => n.attrs.class === "ui-tlaplus").length).toBe(0);
  });

  test("the shell writes TLA⁺ one way: every one a real superscript", () => {
    const footer = toHtml(shellFooterTree());
    expect(footer.match(/<span class="ui-tlaplus">TLA<sup>\+<\/sup><\/span>/g)?.length).toBe(2);
    expect(footer).not.toMatch(/TLA[+⁺]/);
  });
});

describe("shell trees", () => {
  test("the footer line and project links come from facts", () => {
    const html = toHtml(shellFooterTree());
    expect(html).toContain(`tiger-tla ${FACTS.version} · ${FACTS.license}`);
    for (const url of [FACTS.repo.url, FACTS.repo.releasesUrl, FACTS.arena.url, FACTS.fuzztla.findingsUrl]) {
      expect(html).toContain(`href="${url}"`);
    }
    // Round 4: "Benchmarks" is the site's page, never the repository's file.
    expect(html).toContain('<a class="ui-link" href="/docs/explanation/benchmarks">Benchmarks</a>');
    expect(html).not.toContain(FACTS.repo.benchmarksUrl);
  });

  test("the 404 offers three links and no buttons", () => {
    const html = toHtml(notFoundTree("/x"));
    expect(html).not.toContain("ui-btn");
    expect([...html.matchAll(/<li><a class="ui-link" href="([^"]+)">([^<]+)<\/a><\/li>/g)].map((m) => `${m[2]} ${m[1]}`)).toEqual(["Home /", "Learn /learn", "Docs /docs"]);
  });

  test("the active nav item carries aria-current, in the header and the drawer", () => {
    const header = toHtml(shellHeaderTree({ route: { _tag: "DocsArticle", quadrant: "reference", slug: "cli" }, interactive: false }));
    expect(header).toContain('<a class="site-nav-link" href="/docs" aria-current="page">Docs</a>');
    expect(header).not.toContain('href="/learn" aria-current');
    const drawer = toHtml(shellDrawerTree({ route: { _tag: "Playground" }, theme: "dark" }));
    expect(drawer).toContain('<a class="site-drawer-link" href="/playground" aria-current="page">Playground</a>');
    expect(drawer).toContain('aria-pressed="true"');
  });

  test("the Worker header has the app's controls in place, inert, and a Menu link for no scripting", () => {
    const worker = shellHeaderTree({ route, interactive: false });
    const html = toHtml(worker);
    expect(html).toContain('href="#site-footer-nav"');
    const buttons: Array<UiElement> = [];
    walk(worker, (n) => {
      if (n.kind === "el" && n.tag === "button") buttons.push(n);
    });
    expect(buttons.map((b) => b.attrs.class)).toEqual(["site-search", "site-icon-btn theme-toggle", "site-menu-btn"]);
    for (const b of buttons) {
      expect(b.attrs.inert).toBe(true);
      expect(b.attrs["data-requires-js"]).toBe("");
      expect(b.attrs.on).toBeUndefined();
    }
    expect(html).toContain('<button class="site-search" type="button" inert aria-haspopup="dialog" data-requires-js="">');
  });

  test("the Worker header and the app's header are the same boxes: same elements, same classes, same text", () => {
    // Everything but attributes that draw nothing (inert, actions, aria state), and the no-scripting Menu link.
    const shape = (node: UiNode): unknown =>
      node.kind === "text"
        ? node.text
        : node.attrs.class === "site-menu-link"
          ? null
          : [node.tag, node.attrs.class ?? "", node.children.map(shape).filter((c) => c !== null)];
    for (const r of [{ _tag: "Home" }, { _tag: "DocsIndex" }, { _tag: "Playground" }] as const) {
      const worker = shellHeaderTree({ route: r, interactive: false });
      for (const keyHint of ["⌘K", "Ctrl K"]) {
        for (const theme of ["light", "dark"] as const) {
          expect(shape(shellHeaderTree({ route: r, interactive: true, theme, keyHint, drawerOpen: false }))).toEqual(shape(worker));
        }
      }
    }
  });

  test("the Worker page has one main#page-host, one header, one footer, and the skip link first", () => {
    const html = toHtml(edgeShellTree({ _tag: "Home" }, [el("p", {}, ["body"])]));
    expect(html.startsWith('<div class="edge-fallback"><a class="ui-skip" href="#page-host">Skip to content</a>')).toBe(true);
    expect(html.match(/<main /g)?.length).toBe(1);
    expect(html.match(/<header /g)?.length).toBe(1);
    expect(html.match(/<footer /g)?.length).toBe(1);
    expect(html).toContain('<main class="site-main" id="page-host" tabindex="-1"><p>body</p></main>');
  });

  test("the 404 escapes the path", () => {
    expect(toHtml(notFoundTree("/a<b>"))).toContain('<span class="ui-code-piece">/</span><wbr><span class="ui-code-piece">a&lt;b&gt;</span></code>');
    // Round 4: the path breaks only after a slash.
    const html = toHtml(notFoundTree("/docs/reference/no-such-page"));
    expect(html).toContain('<span class="ui-code-piece">docs/</span><wbr><span class="ui-code-piece">reference/</span><wbr><span class="ui-code-piece">no-such-page</span>');
  });

  test("index.html loads nothing from another origin", () => {
    const html = readFileSync(path.join(import.meta.dir, "../../index.html"), "utf8");
    const urls = [...html.matchAll(/(?:href|src)="([^"]+)"/g)].map((m) => m[1] ?? "");
    expect(urls.filter((url) => /^(?:https?:)?\/\//.test(url))).toEqual([]);
    expect(html).not.toContain("fonts.googleapis");
  });
});

// ---------------------------------------------------------------------------------------------
// Highlighting
// ---------------------------------------------------------------------------------------------

const SHELL_LINE = `curl -fsSL https://raw.githubusercontent.com/voiys/tiger-tla/main/install.sh | sh && ttla -workers auto Lease.tla # check`;
const JSON_SAMPLE = `{"status": "invariant", "exit": 12, "distinct": 145, "violated": "NoStaleWrite", "ok": false, "trace": [null, {"clock": 1}]}\n`;
const YAML_SAMPLE = `name: spec\non: [push]\njobs:\n  check:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n      - uses: voiys/tiger-tla@v0.12.1 # pin\n        with:\n          version: v0.12.1\n          spec: Lease.tla\n          workers: 4\n`;

describe("highlight", () => {
  const cases: ReadonlyArray<readonly [Lang, string]> = [
    ["tla", LEASE_TLA],
    ["sh", SHELL_LINE],
    ["json", JSON_SAMPLE],
    ["yaml", YAML_SAMPLE],
    ["cfg", "SPECIFICATION Spec\nCONSTANTS\n  Nodes = {n1, n2} \\* two nodes\nINVARIANT NoStaleWrite\n"],
    ["ts", "const x = `a ${b}` // c\nexport default { n: 1 }\n"],
    ["c", '#include <tiger_tla.h>\nint main(void) { /* x */ return tt_check("a", 2); }\n'],
    ["zig", 'const std = @import("std");\npub fn main() !void { // x\n    _ = 0x1f;\n}\n'],
    ["toml", '# ttla\n[check]\nworkers = 4 # cores\nspec = "Lease.tla"\n"a.b" = \'lit\'\nfail = true\nlist = [1, 2]\n[[jobs]]\nname = """two\nlines"""\nwhen = 1979-05-27\n'],
    ["lua", '-- c\nlocal t = require("tiger_tla") --[[ long\n]] local n = 0x1F + 2.5e3\nfor i = 1, #t do s = s .. [==[raw]==] end\nreturn n ~= nil\n'],
    ["text", "anything <at> all\n"],
  ];
  for (const [lang, source] of cases) {
    test(`${lang} round-trips the text exactly`, () => {
      expect(tokenize(source, lang).map((token) => token.text).join("")).toBe(source);
      expect(highlightLines(source, lang).map((line) => line.map((token) => token.text).join("")).join("\n")).toBe(source);
    });
  }

  test("every language is covered by a case", () => {
    expect(new Set(cases.map(([lang]) => lang))).toEqual(new Set(LANGS.filter((lang) => lang !== "js")));
  });

  test("TLA+ marks what it can be sure of, and nothing inside words", () => {
    const kinds = (source: string) => tokenize(source, "tla").filter((t) => t.kind !== "plain").map((t) => `${t.kind}:${t.text}`);
    expect(kinds("Init == x' = 1 \\* c")).toEqual(["name:Init", "operator:==", "name:x'", "operator:=", "number:1", "comment:\\* c"]);
    expect(kinds("INITIALLY == 1")).toEqual(["name:INITIALLY", "operator:==", "number:1"]);
    expect(kinds("x == \\A i \\in S : TRUE")).toContain("keyword:\\A");
  });

  test("JSON keys are names and values are strings", () => {
    const toks = tokenize(`{"a": "b"}`, "json").filter((t) => t.kind !== "plain");
    expect(toks).toEqual([{ kind: "name", text: '"a"' }, { kind: "string", text: '"b"' }]);
  });

  test("the code block keeps the text, minus decorations, and its copy text is the source", () => {
    const block = codeBlock({ title: "Lease.tla", code: LEASE_TLA, lang: "tla", numbered: true, violated: [{ line: 2 }] });
    let body: UiElement | null = null;
    walk(block, (n) => {
      if (n.kind === "el" && n.attrs.class === "ui-code-body") body = n;
    });
    if (body === null) throw new Error("no code body");
    const strip = (n: UiNode): string =>
      n.kind === "text" ? n.text : n.attrs.class === "ui-code-ln" || n.attrs.class === "ui-code-flag" ? "" : n.children.map(strip).join("");
    expect(strip(body)).toBe(LEASE_TLA.replace(/\n$/, ""));
    expect(toHtml(block)).toContain(`data-action-arg="${LEASE_TLA.replace(/\n$/, "").replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;")}"`);
  });

  test("fence names resolve or fail loudly", () => {
    expect(langFromFence("TLA+")).toBe("tla");
    expect(langFromFence("bash")).toBe("sh");
    expect(() => langFromFence("cobol")).toThrow(/unknown code language/);
  });
});

describe("kit round 4", () => {
  const find = (root: UiNode, predicate: (node: UiElement) => boolean): ReadonlyArray<UiElement> => {
    const out: Array<UiElement> = [];
    walk(root, (node) => {
      if (node.kind === "el" && predicate(node)) out.push(node);
    });
    return out;
  };
  const hasClass = (node: UiElement, name: string): boolean => (node.attrs.class ?? "").split(" ").includes(name);
  const stackLabels = (t: UiElement): ReadonlyArray<unknown> =>
    find(t, (n) => n.tag === "td" || (n.tag === "th" && n.attrs.scope === "row")).map((n) => n.attrs["data-label"]);

  test("a stacked two-column table prints no labels: the first cell is the title, the second its text", () => {
    const t = table({ caption: "Other commands", head: ["Command", "What it does"], rows: [[[code("ttla lsp")], "Language server."]], mobile: "stack" });
    expect(stackLabels(t)).toEqual([undefined, undefined]);
    // The head stays in the table, for screen readers.
    expect(toHtml(t)).toContain('<th role="columnheader" scope="col">What it does</th>');
  });

  test("from three columns, every column after the first keeps its label, unless the table says otherwise", () => {
    const head = ["Code", "Name", "Meaning"];
    const rows = [["12", "violation", "An invariant failed."]];
    expect(stackLabels(table({ caption: "c", head, rows, mobile: "stack" }))).toEqual([undefined, "Name", "Meaning"]);
    expect(stackLabels(table({ caption: "c", head, rows, mobile: "stack", stackLabels: false }))).toEqual([undefined, undefined, undefined]);
    expect(stackLabels(table({ caption: "c", head, rows, mobile: "stack", stackLabels: [2] }))).toEqual([undefined, undefined, "Meaning"]);
    expect(stackLabels(table({ caption: "c", head: ["A", "B"], rows: [["1", "2"]], mobile: "stack", stackLabels: true }))).toEqual([undefined, "B"]);
    expect(stackLabels(table({ caption: "c", head, rows, mobile: "stack", rowHeaders: false, stackLabels: [0, 1] }))).toEqual(["Code", "Name", undefined]);
    // A scrolling table never carries stacked labels.
    expect(stackLabels(table({ caption: "c", head, rows, mobile: "scroll" }))).toEqual([undefined, undefined, undefined]);
  });

  test("stackLabels fails loudly on a column that is not there or is the row's title", () => {
    const head = ["Code", "Name", "Meaning"];
    const rows = [["12", "violation", "An invariant failed."]];
    expect(() => table({ caption: "c", head, rows, mobile: "stack", stackLabels: [3] })).toThrow(/names column 3, the table has 3/);
    expect(() => table({ caption: "c", head, rows, mobile: "stack", stackLabels: [0] })).toThrow(/row's title/);
  });

  test("inline code up to 30 characters is one unbroken element", () => {
    expect(toHtml(code("--diff-trace"))).toBe('<code class="ui-inline-code">--diff-trace</code>');
    expect(toHtml(code("ttla check --workers auto Spe.tla"))).toContain("ui-inline-code--long");
    expect(toHtml(code("x".repeat(30)))).toBe(`<code class="ui-inline-code">${"x".repeat(30)}</code>`);
  });

  test("longer inline code breaks only after a space, /, = or , and copies back exactly", () => {
    const value = "ttla check --config=Oversell.cfg examples/Oversell.tla";
    const node = code(value);
    expect(textOf(node)).toBe(value);
    expect(toHtml(node)).toBe(
      '<code class="ui-inline-code ui-inline-code--long"><span class="ui-code-piece">ttla</span> <span class="ui-code-piece">check</span> ' +
        '<span class="ui-code-piece">--config=</span><wbr><span class="ui-code-piece">Oversell.cfg</span> ' +
        '<span class="ui-code-piece">examples/</span><wbr><span class="ui-code-piece">Oversell.tla</span></code>',
    );
    // Never between two slashes, never at the end, and a hyphen is never a piece edge.
    const url = toHtml(code("https://tiger-tla.dev/docs/reference/cli/"));
    expect(url).toContain('<span class="ui-code-piece">https://</span><wbr><span class="ui-code-piece">tiger-tla.dev/</span><wbr>');
    expect(url.endsWith('<span class="ui-code-piece">cli/</span></code>')).toBe(true);
    // The last resort: a piece longer than 30 characters is a box of its own (CSS breaks it only when
    // it is wider than the line, and never prefers a hyphen).
    const long = code(`run ${"a-".repeat(20)}`);
    expect(toHtml(long)).toContain(` <span class="ui-code-piece ui-code-piece--long">${"a-".repeat(20)}</span></code>`);
  });

  test("a command row takes a PowerShell prompt; $ stays the default", () => {
    expect(toHtml(commandRow({ command: "ttla Spec.tla" }))).toContain('<span class="ui-cmd-prompt" aria-hidden="true">$</span>');
    const ps = commandRow({ command: "irm https://tiger-tla.dev/install.ps1 | iex", prompt: "PS>" });
    expect(ps.attrs["data-prompt"]).toBe("PS>");
    expect(toHtml(ps)).toContain('<span class="ui-cmd-prompt" aria-hidden="true">PS&gt;</span>');
    // The prompt is never copied.
    const [copy] = find(ps, (n) => hasClass(n, "ui-copy"));
    expect(copy?.attrs.on?.click).toEqual(["copy", "irm https://tiger-tla.dev/install.ps1 | iex"]);
  });

  test("a command argument with a slash breaks only after a slash; the text is still the command", () => {
    const command = "curl -fsSL https://tiger-tla.dev/install.sh | sh";
    const row = commandRow({ command });
    const [codeEl] = find(row, (n) => hasClass(n, "ui-cmd-text"));
    if (codeEl === undefined) throw new Error("no ui-cmd-text");
    expect(textOf(codeEl)).toBe(command);
    const url = find(codeEl, (n) => hasClass(n, "ui-cmd-arg")).find((n) => textOf(n).startsWith("https"));
    if (url === undefined) throw new Error("no URL argument");
    expect(toHtml(url)).toBe(
      '<span class="ui-cmd-arg"><span class="ui-code-piece">https://</span><wbr><span class="ui-code-piece">tiger-tla.dev/</span><wbr><span class="ui-code-piece">install.sh</span></span>',
    );
    // An argument without a slash is one text node, as before.
    const flag = find(codeEl, (n) => hasClass(n, "ui-cmd-arg")).find((n) => textOf(n) === "-fsSL");
    expect(flag?.children).toEqual([text("-fsSL")]);
  });

  test("checkbox takes describedBy: ids as a list or a string; empty ids drop out", () => {
    const input = (node: UiElement): UiElement | undefined => find(node, (n) => n.tag === "input")[0];
    expect(input(checkbox({ id: "a", label: "A", checked: false, describedBy: ["a-hint", "a-error"] }))?.attrs["aria-describedby"]).toBe("a-hint a-error");
    expect(input(checkbox({ id: "a", label: "A", checked: false, describedBy: "a-hint" }))?.attrs["aria-describedby"]).toBe("a-hint");
    expect(input(checkbox({ id: "a", label: "A", checked: false, describedBy: "" }))?.attrs["aria-describedby"]).toBeUndefined();
    expect(input(checkbox({ id: "a", label: "A", checked: false, describedBy: ["", "a-hint"] }))?.attrs["aria-describedby"]).toBe("a-hint");
    expect(() => checkbox({ id: "a", label: "A", checked: false, describedBy: ["a hint"] })).toThrow(/whitespace/);
  });

  test("codeBlock({ ranges }) shows an excerpt: real line numbers, a gap row, the whole file copied", () => {
    const code = Array.from({ length: 12 }, (_, i) => `line ${i + 1}`).join("\n");
    const block = codeBlock({ title: "Oversell.tla", code, lang: "text", numbered: true, ranges: [[2, 3], [10, 11]], marks: [10], violated: [{ line: 3 }] });
    const rows = find(block, (n) => hasClass(n, "ui-code-line"));
    expect(rows.map((r) => textOf(r).replace("\n", ""))).toEqual(["2line 2", "3line 3violated", "⋯", "10line 10", "11line 11"]);
    expect(rows[2]?.attrs["aria-hidden"]).toBe("true");
    expect(rows[3]?.attrs["data-mark"]).toBe("");
    expect(rows[1]?.attrs["data-violated"]).toBe("");
    const [pre] = find(block, (n) => n.tag === "pre");
    expect(pre?.attrs.vars).toEqual({ "--lines": "5", "--ln-digits": "2" });
    const [copy] = find(block, (n) => hasClass(n, "ui-copy"));
    expect(copy?.attrs.on?.click).toEqual(["copy", code]);
  });

  test("ranges fail loudly: outside the file, out of order or touching, a mark outside them", () => {
    const code = "a\nb\nc\nd\ne";
    expect(() => codeBlock({ title: "t", code, lang: "text", ranges: [[4, 6]] })).toThrow(/not inside 1..5/);
    expect(() => codeBlock({ title: "t", code, lang: "text", ranges: [[3, 4], [1, 2]] })).toThrow(/overlaps or touches/);
    expect(() => codeBlock({ title: "t", code, lang: "text", ranges: [[1, 2], [3, 4]] })).toThrow(/merge them/);
    expect(() => codeBlock({ title: "t", code, lang: "text", ranges: [[1, 2]], marks: [4] })).toThrow(/not inside the shown ranges/);
    expect(() => codeBlock({ title: "t", code, lang: "text", ranges: [] })).toThrow(/empty/);
  });

  test("terminalBlock({ ranges }) starts where it is told; the copy button still copies the command", () => {
    const output = ["Error: Invariant NoOversell is violated.", "x", "y", "State 5:", "/\\ sold = 2"].join("\n");
    const block = terminalBlock({ command: "ttla Oversell.tla", output, ranges: [[1, 1], [4, 5]] });
    const rows = find(block, (n) => hasClass(n, "ui-code-line"));
    expect(rows.map((r) => textOf(r).replace("\n", ""))).toEqual(["Error: Invariant NoOversell is violated.", "⋯", "State 5:", "/\\ sold = 2"]);
    expect(hasClass(rows[1] as UiElement, "ui-code-gap")).toBe(true);
    const [copy] = find(block, (n) => hasClass(n, "ui-copy"));
    expect(copy?.attrs.on?.click).toEqual(["copy", "ttla Oversell.tla"]);
  });

  test("codeBlock({ showTitle: false }) keeps only the copy button; the title still names region and button", () => {
    const block = codeBlock({ title: "Oversell.tla", code: "a", lang: "text", showTitle: false });
    const [bar] = find(block, (n) => hasClass(n, "ui-code-bar"));
    expect(bar?.attrs.class).toBe("ui-code-bar ui-code-bar--untitled");
    expect(find(block, (n) => hasClass(n, "ui-code-title"))).toEqual([]);
    expect(find(block, (n) => hasClass(n, "ui-copy"))[0]?.attrs["aria-label"]).toBe("Copy Oversell.tla");
    expect(find(block, (n) => n.tag === "pre")[0]?.attrs["aria-label"]).toBe("Oversell.tla");
    // No title and no copy button: no bar at all.
    expect(find(codeBlock({ title: "x", code: "a", lang: "text", showTitle: false, copy: false }), (n) => hasClass(n, "ui-code-bar"))).toEqual([]);
  });

  test("a button label sets TLA+ with the raised plus, in one span so the spaces stay", () => {
    const b = button({ label: "See the results on the TLA⁺ Arena", variant: "line", href: "https://example.com/arena" });
    expect(toHtml(b)).toBe('<a class="ui-btn ui-btn--line" href="https://example.com/arena"><span class="ui-btn-label">See the results on the <span class="ui-tlaplus">TLA<sup>+</sup></span> Arena</span></a>');
    expect(textOf(button({ label: "Learn TLA+ in eight chapters", variant: "solid", href: "/learn" }))).toBe("Learn TLA+ in eight chapters");
    expect(toHtml(button({ label: "Check", variant: "solid", on: ["check", ""] }))).toContain(">Check</button>");
    expect(toHtml(button({ label: [code("ttla"), " docs"], variant: "line", href: "/docs" }))).toContain('<span class="ui-btn-label"><code class="ui-inline-code">ttla</code> docs</span>');
  });

  test("tabs({ mono }) sets the labels (and their no-JS titles) in mono, per strip or per item", () => {
    const strip = tabs({ id: "sub", label: "Subcommand", selected: "check", mono: true, items: [{ id: "check", label: "check", panel: ["a"] }, { id: "pcal", label: "pcal", panel: ["b"] }] });
    expect(find(strip, (n) => hasClass(n, "ui-tab")).every((t) => hasClass(t, "ui-tab--mono"))).toBe(true);
    expect(find(strip, (n) => hasClass(n, "ui-tabpanel-title")).every((t) => hasClass(t, "ui-tabpanel-title--mono"))).toBe(true);
    const mixed = tabs({ id: "f", label: "Files", selected: "a", items: [{ id: "a", label: "Spec.tla", panel: ["a"], mono: true }, { id: "b", label: "Notes", panel: ["b"] }] });
    expect(find(mixed, (n) => hasClass(n, "ui-tab")).map((t) => hasClass(t, "ui-tab--mono"))).toEqual([true, false]);
  });

  test("the footer's link groups carry their name, for the phone layout (two columns read downwards)", () => {
    const html = toHtml(shellFooterTree());
    for (const name of ["site", "agents", "project"]) expect(html).toContain(`class="site-footer-group site-footer-group--${name}"`);
  });

  test("button({ disabled }) is off but reachable: aria-disabled, no action, never a link", () => {
    const off = button({ label: "Step back", variant: "line", on: ["step", "-1"], disabled: true, describedBy: "why" });
    expect(toHtml(off)).toBe('<button class="ui-btn ui-btn--line" type="button" aria-describedby="why" aria-disabled="true">Step back</button>');
    expect(off.attrs.on).toBeUndefined();
    expect(() => button({ label: "Docs", variant: "line", href: "/docs", disabled: true })).toThrow(/never disabled/);
  });

  test("disabled controls draw a solid soft rule, never a dashed one", () => {
    const css = readFileSync(path.join(import.meta.dir, "../tokens.css"), "utf8");
    expect(css).not.toMatch(/\bdashed\b(?![^*]*\*\/)/);
    expect(css).toMatch(/\.ui-btn\[aria-disabled="true"\], \.ui-btn:disabled \{\s*border-style: solid;\s*border-color: var\(--rule-soft\);/);
  });
});

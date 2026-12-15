---
version: alpha
name: workerd.dev (reference)
description: >-
  The visual design of https://workerd.dev, compiled from computed styles on its public pages:
  a light, ruled engineering sheet in one ink with three oranges kept for brand and diagrams.
  Reference only; not normative for tiger-tla.dev.
colors:
  # Mode-agnostic: the three oranges render the same in both schemes.
  orange-light: "#ffd581"
  orange-medium: "#fea700"
  orange-dark: "#f46021"
  # Home and docs, light. Home has no other scheme.
  light:
    primary: "{colors.light.ink}"
    paper: "#ffffff"
    ink: "#1f1f1f"
    ink-hover: "#353535"
    muted: "#5c5c5c"
    panel: "#f5f5f5"
    panel-hover: "#ededed"
    dot: "#d1d1d1"
    rail: "#d1d1d1"
    rule: "{colors.light.ink}"
    code-keyword: "#b34f29"
    code-string: "#1f7e48"
    code-function: "#2268e1"
  # Docs and the 404 only, following the system setting.
  dark:
    primary: "{colors.dark.ink}"
    paper: "#1f1f1f"
    ink: "#ffffff"
    muted: "#c2c2c2"
    panel: "#2a2a2a"
    rail: "#4a4a4a"
    rule: "{colors.dark.ink}"
    code-keyword: "#fea700"
    code-string: "#80d328"
    code-function: "#38c5f6"
typography:
  # Top level: 1024 px and wider. Groups `below-N` apply at widths under N px.
  home-display:
    fontFamily: Geist
    fontSize: 72px
    fontWeight: 400
    lineHeight: 72px
    letterSpacing: -0.02em
  home-lead:
    fontFamily: Geist
    fontSize: 20px
    fontWeight: 350
    lineHeight: 32px
    letterSpacing: -0.02em
  home-h2:
    fontFamily: Geist
    fontSize: 32px
    fontWeight: 400
    lineHeight: 40px
    letterSpacing: -0.02em
  cta-h2:
    fontFamily: Geist
    fontSize: 32px
    fontWeight: 400
    lineHeight: 40px
    letterSpacing: -0.02em
  body:
    fontFamily: Geist
    fontSize: 16px
    fontWeight: 350
    lineHeight: 24px
    letterSpacing: -0.02em
  body-strong:
    fontFamily: Geist
    fontSize: 16px
    fontWeight: 400
    lineHeight: 24px
    letterSpacing: -0.02em
  small:
    fontFamily: Geist
    fontSize: 12px
    fontWeight: 350
    lineHeight: 16px
    letterSpacing: -0.02em
  code:
    fontFamily: Paper Mono
    fontSize: 12px
    fontWeight: 400
    lineHeight: 16px
    letterSpacing: -0.02em
  command:
    fontFamily: Paper Mono
    fontSize: 12px
    fontWeight: 400
    lineHeight: 16px
    letterSpacing: 0em
  code-tab:
    fontFamily: Paper Mono
    fontSize: 12px
    fontWeight: 400
    lineHeight: 24px
    letterSpacing: 0em
  status:
    fontFamily: Paper Mono
    fontSize: 12px
    fontWeight: 400
    lineHeight: 24px
    letterSpacing: 0em
  inline-code:
    fontFamily: Paper Mono
    fontSize: 12px
    fontWeight: 400
    lineHeight: 12px
    letterSpacing: 0em
  diagram-label:
    fontFamily: Paper Mono
    fontSize: 12px
    fontWeight: 350
    letterSpacing: 0em
  schematic-label:
    fontFamily: Paper Mono
    fontSize: 14px
    fontWeight: 350
    letterSpacing: 0em
  docs-h1:
    fontFamily: Geist
    fontSize: 48px
    fontWeight: 400
    lineHeight: 56px
    letterSpacing: -0.02em
  docs-h2:
    fontFamily: Geist
    fontSize: 32px
    fontWeight: 400
    lineHeight: 40px
    letterSpacing: -0.02em
  docs-h3:
    fontFamily: Geist
    fontSize: 24px
    fontWeight: 400
    lineHeight: 32px
    letterSpacing: -0.02em
  docs-link:
    fontFamily: Geist
    fontSize: 16px
    fontWeight: 500
    lineHeight: 24px
    letterSpacing: -0.02em
  docs-strong:
    fontFamily: Geist
    fontSize: 16px
    fontWeight: 600
    lineHeight: 24px
    letterSpacing: -0.02em
  docs-sidebar:
    fontFamily: Geist
    fontSize: 14px
    fontWeight: 450
    lineHeight: 20px
    letterSpacing: -0.32px
  docs-sidebar-group:
    fontFamily: Geist
    fontSize: 14px
    fontWeight: 500
    lineHeight: 20px
    letterSpacing: -0.32px
  docs-toc-title:
    fontFamily: Geist
    fontSize: 14px
    fontWeight: 600
    lineHeight: 20px
    letterSpacing: -0.32px
  docs-small:
    fontFamily: Geist
    fontSize: 14px
    fontWeight: 350
    lineHeight: 20px
    letterSpacing: -0.32px
  docs-table-head:
    fontFamily: Geist
    fontSize: 14px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: -0.32px
  docs-meta:
    fontFamily: Geist
    fontSize: 13px
    fontWeight: 350
    lineHeight: 20px
    letterSpacing: -0.32px
  docs-breadcrumb:
    fontFamily: Geist
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: -0.32px
  docs-pager-label:
    fontFamily: Geist
    fontSize: 11px
    fontWeight: 350
    lineHeight: 16px
    letterSpacing: -0.32px
  docs-pager-title:
    fontFamily: Geist
    fontSize: 14px
    fontWeight: 500
    lineHeight: 20px
    letterSpacing: -0.32px
  docs-code:
    fontFamily: Paper Mono
    fontSize: 12px
    fontWeight: 350
    lineHeight: 16px
    letterSpacing: 0em
  docs-code-title:
    fontFamily: Paper Mono
    fontSize: 12px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: -0.32px
  docs-inline-code:
    fontFamily: Paper Mono
    fontSize: 14px
    fontWeight: 450
    lineHeight: 14px
    letterSpacing: 0em
  docs-kbd:
    fontFamily: Paper Mono
    fontSize: 10px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0em
  not-found-title:
    fontFamily: Geist
    fontSize: 48px
    fontWeight: 400
    lineHeight: 60px
    letterSpacing: -0.02em
  not-found-text:
    fontFamily: Geist
    fontSize: 17px
    fontWeight: 350
    lineHeight: 1.625
    letterSpacing: -0.32px
  below-1024:
    home-display:
      fontFamily: Geist
      fontSize: 60px
      fontWeight: 400
      lineHeight: 72px
      letterSpacing: -0.02em
    home-lead:
      fontFamily: Geist
      fontSize: 16px
      fontWeight: 350
      lineHeight: 24px
      letterSpacing: -0.02em
    home-h2:
      fontFamily: Geist
      fontSize: 28px
      fontWeight: 400
      lineHeight: 40px
      letterSpacing: -0.02em
  below-600:
    cta-h2:
      fontFamily: Geist
      fontSize: 24px
      fontWeight: 400
      lineHeight: 32px
      letterSpacing: -0.02em
  below-540:
    home-display:
      fontFamily: Geist
      fontSize: 48px
      fontWeight: 400
      lineHeight: 56px
      letterSpacing: -0.02em
  below-480:
    command:
      fontFamily: Paper Mono
      fontSize: 11px
      fontWeight: 400
      lineHeight: 16px
      letterSpacing: 0em
  below-428:
    home-display:
      fontFamily: Geist
      fontSize: 44px
      fontWeight: 400
      lineHeight: 48px
      letterSpacing: -0.02em
  below-400:
    home-display:
      fontFamily: Geist
      fontSize: 40px
      fontWeight: 400
      lineHeight: 48px
      letterSpacing: -0.02em
rounded:
  none: 0px
  docs-copy-button: 6px
  docs-pager-key: 5px
spacing:
  space-1: 4px
  space-2: 8px
  space-3: 16px
  space-4: 24px
  space-5: 32px
  space-6: 48px
  space-7: 64px
  space-8: 96px
  baseline: 8px
  page-max: 1512px
  grid-columns: 12
  grid-margin: 24px
  grid-inset: 28px
  header: 72px
  hero-top: 88px
  docs-content: 696px
  docs-sidebar: 300px
  docs-toc: 288px
  below-1024:
    grid-columns: 4
    grid-margin: 12px
    grid-inset: 16px
    header: 56px
    hero-top: 48px
motion:
  hover:
    duration: 0ms
    delay: 0ms
    timingFunction: linear
  nav-wipe:
    duration: 180ms
    delay: 0ms
    timingFunction: cubic-bezier(0.22, 1, 0.36, 1)
  nav-wipe-second:
    duration: 180ms
    delay: 70ms
    timingFunction: cubic-bezier(0.22, 1, 0.36, 1)
  nav-wipe-third:
    duration: 180ms
    delay: 140ms
    timingFunction: cubic-bezier(0.22, 1, 0.36, 1)
  docs-nav-wipe:
    duration: 360ms
    delay: 0ms
    timingFunction: cubic-bezier(0.22, 1, 0.36, 1)
  docs-state-change:
    duration: 150ms
    delay: 0ms
    timingFunction: cubic-bezier(0.4, 0, 0.2, 1)
  docs-underline:
    duration: 150ms
    delay: 0ms
    timingFunction: ease
  docs-page-change:
    duration: 180ms
    delay: 0ms
    timingFunction: cubic-bezier(0.76, 0, 0.24, 1)
  docs-pager-highlight:
    duration: 280ms
    delay: 0ms
    timingFunction: cubic-bezier(0.32, 0.72, 0, 1)
  docs-key-press:
    duration: 80ms
    delay: 0ms
    timingFunction: ease-out
  diagram-loop:
    duration: 7000ms
    delay: 0ms
    timingFunction: steps(1)
  typing-dots:
    duration: 420ms
    delay: 0ms
    timingFunction: cubic-bezier(0.37, 0, 0.63, 1)
  hero-loop:
    duration: 30000ms
    delay: 0ms
    timingFunction: cubic-bezier(0.22, 1, 0.36, 1)
components:
  # Frame. Rules are 1px ink fills: pseudo-elements for the frame, inset shadows for sections.
  frame-rule:
    backgroundColor: "{colors.light.rule}"
    width: 1px
  section-rule:
    backgroundColor: "{colors.light.rule}"
    height: 1px
  header:
    backgroundColor: "{colors.light.paper}"
    textColor: "{colors.light.ink}"
    height: "{spacing.header}"
    padding: "{spacing.grid-inset}"
  wordmark:
    width: 144px
    height: 24px
  nav-link:
    textColor: "{colors.light.ink}"
    typography: "{typography.body}"
  nav-fill-light:
    backgroundColor: "{colors.orange-light}"
    textColor: "{colors.light.ink}"
    padding: "{spacing.space-2}"
  nav-fill-dark:
    backgroundColor: "{colors.orange-dark}"
    textColor: "{colors.light.ink}"
    padding: "{spacing.space-2}"
  nav-fill-medium:
    backgroundColor: "{colors.orange-medium}"
    textColor: "{colors.light.ink}"
    padding: "{spacing.space-2}"
  # Buttons and command rows
  button-dark:
    backgroundColor: "{colors.light.ink}"
    textColor: "{colors.light.paper}"
    typography: "{typography.body}"
    rounded: "{rounded.none}"
    height: 48px
    padding: "{spacing.space-4}"
  button-dark-hover:
    backgroundColor: "{colors.light.ink-hover}"
    textColor: "{colors.light.paper}"
  button-outline:
    textColor: "{colors.light.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.none}"
    height: 48px
    padding: "{spacing.space-4}"
  button-outline-hover:
    backgroundColor: "{colors.light.panel}"
    textColor: "{colors.light.ink}"
  install-command:
    backgroundColor: "{colors.light.panel}"
    textColor: "{colors.light.ink}"
    typography: "{typography.command}"
    height: 48px
    padding: "{spacing.space-3}"
  install-command-hover:
    backgroundColor: "{colors.light.panel-hover}"
    textColor: "{colors.light.ink}"
  # Code
  code-panel:
    backgroundColor: "{colors.light.panel}"
    textColor: "{colors.light.ink}"
    typography: "{typography.code}"
    padding: "{spacing.space-3}"
  code-tab:
    textColor: "{colors.light.ink}"
    typography: "{typography.code-tab}"
    height: 32px
    padding: "{spacing.space-3}"
  code-copy:
    backgroundColor: "{colors.light.panel}"
    size: 32px
  code-keyword:
    backgroundColor: "{colors.light.panel}"
    textColor: "{colors.light.code-keyword}"
  code-string:
    backgroundColor: "{colors.light.panel}"
    textColor: "{colors.light.code-string}"
  code-function:
    backgroundColor: "{colors.light.panel}"
    textColor: "{colors.light.code-function}"
  code-punctuation:
    backgroundColor: "{colors.light.panel}"
    textColor: "{colors.light.muted}"
  inline-code:
    textColor: "{colors.light.ink}"
    typography: "{typography.inline-code}"
  # Content
  hero-title:
    textColor: "{colors.light.ink}"
    typography: "{typography.home-display}"
  hero-lead:
    textColor: "{colors.light.muted}"
    typography: "{typography.home-lead}"
  section-title:
    textColor: "{colors.light.ink}"
    typography: "{typography.home-h2}"
  definition:
    textColor: "{colors.light.ink}"
    typography: "{typography.body}"
  property-lead:
    textColor: "{colors.light.ink}"
    typography: "{typography.body-strong}"
  property-text:
    textColor: "{colors.light.muted}"
    typography: "{typography.body}"
  steps-note:
    backgroundColor: "{colors.light.paper}"
    textColor: "{colors.light.ink}"
    typography: "{typography.small}"
    padding: "{spacing.space-2}"
  figure-ground:
    backgroundColor: "{colors.light.panel}"
  figure-dot:
    backgroundColor: "{colors.light.dot}"
    size: 1.33px
  use-case-visual:
    backgroundColor: "{colors.light.panel}"
    height: 272px
  use-case-copy:
    textColor: "{colors.light.muted}"
    typography: "{typography.body}"
    padding: "{spacing.space-4}"
  table-head:
    textColor: "{colors.light.muted}"
    typography: "{typography.body}"
    height: 40px
    padding: "{spacing.space-2}"
  table-row:
    textColor: "{colors.light.ink}"
    typography: "{typography.body}"
    height: 40px
    padding: "{spacing.space-2}"
  table-row-name:
    textColor: "{colors.light.ink}"
    typography: "{typography.body-strong}"
  status-supported:
    backgroundColor: "{colors.orange-light}"
    textColor: "{colors.light.ink}"
    typography: "{typography.status}"
    height: 24px
    width: 88px
  status-experimental:
    textColor: "{colors.light.ink}"
    typography: "{typography.status}"
    height: 24px
    width: 112px
  cta-block:
    backgroundColor: "{colors.light.ink}"
    textColor: "{colors.light.paper}"
    typography: "{typography.cta-h2}"
    padding: "{spacing.space-6}"
  cta-action:
    textColor: "{colors.light.paper}"
    typography: "{typography.body}"
    height: 48px
    padding: "{spacing.space-4}"
  cta-action-hover:
    backgroundColor: "{colors.light.ink-hover}"
    textColor: "{colors.light.paper}"
  footer:
    textColor: "{colors.light.ink}"
    typography: "{typography.body}"
    height: 64px
  # Docs
  docs-header:
    backgroundColor: "{colors.light.paper}"
    textColor: "{colors.light.ink}"
    height: "{spacing.header}"
    padding: "{spacing.grid-inset}"
  docs-search:
    backgroundColor: "{colors.light.paper}"
    textColor: "{colors.light.muted}"
    typography: "{typography.docs-small}"
    height: 34px
  docs-key:
    backgroundColor: "{colors.light.panel}"
    textColor: "{colors.light.muted}"
    typography: "{typography.docs-kbd}"
  docs-sidebar-link:
    textColor: "{colors.light.muted}"
    typography: "{typography.docs-sidebar}"
    height: 32px
    padding: 12px
  docs-sidebar-link-hover:
    backgroundColor: "{colors.light.panel}"
    textColor: "{colors.light.ink}"
  docs-sidebar-link-current:
    backgroundColor: "{colors.light.panel}"
    textColor: "{colors.light.ink}"
  docs-toc-rail:
    backgroundColor: "{colors.light.rail}"
    width: 2px
  docs-breadcrumb:
    textColor: "{colors.light.muted}"
    typography: "{typography.docs-breadcrumb}"
  docs-body:
    backgroundColor: "{colors.light.paper}"
    textColor: "{colors.light.ink}"
    typography: "{typography.body}"
    width: "{spacing.docs-content}"
  docs-link:
    textColor: "{colors.light.ink}"
    typography: "{typography.docs-link}"
  docs-code-figure:
    backgroundColor: "{colors.light.panel}"
    textColor: "{colors.light.ink}"
    typography: "{typography.docs-code}"
    padding: 12px
  docs-code-title:
    backgroundColor: "{colors.light.paper}"
    textColor: "{colors.light.ink}"
    typography: "{typography.docs-code-title}"
    height: 32px
    padding: "{spacing.space-3}"
  docs-code-copy:
    textColor: "{colors.light.muted}"
    rounded: "{rounded.docs-copy-button}"
    size: 28px
  docs-inline-code:
    backgroundColor: "{colors.light.panel}"
    textColor: "{colors.light.ink}"
    typography: "{typography.docs-inline-code}"
    padding: 5px
  docs-table-head:
    textColor: "{colors.light.muted}"
    typography: "{typography.docs-table-head}"
    padding: 14px
  docs-table-cell:
    textColor: "{colors.light.ink}"
    typography: "{typography.docs-small}"
    padding: 14px
  docs-pager:
    textColor: "{colors.light.ink}"
    typography: "{typography.docs-pager-title}"
  docs-pager-key:
    backgroundColor: "{colors.light.paper}"
    textColor: "{colors.light.muted}"
    rounded: "{rounded.docs-pager-key}"
    size: 20px
  docs-skip-link:
    backgroundColor: "{colors.light.ink}"
    textColor: "{colors.light.paper}"
  not-found-label:
    textColor: "{colors.light.muted}"
    typography: "{typography.docs-pager-title}"
  not-found-title:
    textColor: "{colors.light.ink}"
    typography: "{typography.not-found-title}"
  not-found-text:
    textColor: "{colors.light.muted}"
    typography: "{typography.not-found-text}"
  not-found-button:
    backgroundColor: "{colors.light.ink}"
    textColor: "{colors.light.paper}"
    padding: "{spacing.space-4}"
  # Docs and 404 in the dark scheme
  docs-body-dark:
    backgroundColor: "{colors.dark.paper}"
    textColor: "{colors.dark.ink}"
  docs-muted-dark:
    backgroundColor: "{colors.dark.paper}"
    textColor: "{colors.dark.muted}"
  docs-code-figure-dark:
    backgroundColor: "{colors.dark.panel}"
    textColor: "{colors.dark.ink}"
  docs-sidebar-link-current-dark:
    backgroundColor: "{colors.dark.panel}"
    textColor: "{colors.dark.ink}"
  docs-rule-dark:
    backgroundColor: "{colors.dark.rule}"
    height: 1px
  docs-toc-rail-dark:
    backgroundColor: "{colors.dark.rail}"
    width: 2px
  docs-skip-link-dark:
    backgroundColor: "{colors.dark.ink}"
    textColor: "{colors.dark.paper}"
  code-keyword-dark:
    backgroundColor: "{colors.dark.panel}"
    textColor: "{colors.dark.code-keyword}"
  code-string-dark:
    backgroundColor: "{colors.dark.panel}"
    textColor: "{colors.dark.code-string}"
  code-function-dark:
    backgroundColor: "{colors.dark.panel}"
    textColor: "{colors.dark.code-function}"
---

<!--
Source: https://workerd.dev (/, /docs/, /docs/services/durable-objects/, /docs/cloudflare-compat/,
and an unknown path for the 404).
Compiled: 2026-12-15.
Browser: headless Chrome 151.0.7922.108 (puppeteer-core) on a Linux sandbox, viewports 1440x900 and
390x844 (deviceScaleFactor 2, mobile), prefers-color-scheme light and dark; a second pass read the
type steps at 1391, 1135, 1023, 768, 600, 540, 428 and 400 px, hover and focus states, the frame
rules and reduced motion. Values are getComputedStyle readings, not estimates.
Recompile: site/design/workerd/measure.mjs and measure-states.mjs (run on a machine with Chrome and
puppeteer-core), then derive.mjs on their output.
Reference only: this is another site's design, described from its public pages. It is not normative
for tiger-tla.dev; see ../DESIGN.md.
-->

# workerd.dev, compiled

## Overview

A light engineering sheet for a server runtime. The home page is a single hand-built page drawn on
a 12-column grid between two full-height ink rules; the docs are a separate documentation theme
re-skinned with the same tokens. Everything is ink on white with one light grey panel for material
things (code, commands, figures); three oranges are the brand and appear only as fills in diagrams,
the "Supported" pill and the navigation wipe. Type is a variable sans set light (350) for reading
and 400 for headings, with a mono for code and labels. Density is low on home (one idea per
section, eight sections, 3,464 px at 1440) and ordinary documentation density in the docs.

The home page is light only: with a dark preference it renders identically. The docs and the 404
follow the system setting into a real dark scheme.

## Colors

- **Paper** (`paper`, white) is every page ground. **Ink** (`ink`, #1f1f1f) is text, every rule at
  every level, the dark button and the one inverted closing block. **Muted** (`muted`) is supporting
  text: the hero lead, property sentences, table heads, use-case copy.
- **Panel** (`panel`, #f5f5f5) grounds code, command rows, figures and use-case art; **panel hover**
  (`panel-hover`) is a command row under the pointer. **Dot** (`dot`) is the figure texture.
- **The oranges** (`orange-light`, `orange-medium`, `orange-dark`) are brand and diagram fills, the
  "Supported" status fill and the three layers of the navigation hover wipe. Never text, never a
  link colour, never a button.
- **Code** uses three hues on panel: keyword and number (`code-keyword`), string (`code-string`),
  function, type and key (`code-function`); punctuation is muted and names stay ink. A fourth red
  is declared and was not seen in use.
- **Dark** (docs and 404): ground #1f1f1f, text white, muted #c2c2c2, panel #2a2a2a; every rule is
  white, so frames stay full contrast; the code hues brighten. The focus ring stays #1f1f1f in both
  schemes.
- The docs theme's own status colours (info, success, warning, danger) are all set to the dark
  orange: no semantic red or green exists anywhere.

## Typography

**Geist** (variable, 100 to 900) for everything read and **Paper Mono** (a static 400 OTF) for code,
commands, tabs and status pills. Weights in use: 350 for body, 400 for headings, bold lead-ins and
buttons; the docs add 450, 500 and 600 for links, navigation and emphasis. Every Geist element on
home tracks at -0.02em; in the docs the tracking is inherited as a fixed -0.32px, so 14px text
tracks as tightly as 16px. Mono resets to normal tracking in commands, tabs, pills and docs code;
home code blocks and the docs code title inherit the sans tracking. Requested weights 350 and 450 on Paper Mono render as its only face,
400.

The home scale is 12, 16, 20, 32 and 72 px, all on 8px line heights; the H3 is set at the H2 size.
The hero headline steps down with the width (72, then 60 under 1024, 48 under 540, 44 under 428, 40
under 400) and the lead drops to 16/24 under 1024. The docs scale is 48, 32, 24 and 16 with
navigation at 14 and 13, breadcrumbs at 12 and pager labels at 11. The 404 uses 48/60 and 17px text.

## Layout

The home page spans up to `page-max` (1512px) with a `grid-margin` (24px) outside two 1px ink rules
drawn as the page's `::before` and `::after`. Inside, 12 columns (116px each at 1440) with no
gutter; text sits `grid-inset` (28px) from a column line. Sections are separated by 1px ink rules
drawn as inset shadows, so a rule never shifts layout; the only open whitespace is a 56px gap above
the services table. Placement is by column: hero copy in 2 to 6 and art in 8 to 12, code 1 to 5
and copy 7 to 11, three use cases of 4 columns, the closing block in 7 to 12.

Spacing uses the eight steps of `space-1` to `space-8` (4 to 96) on an 8px `baseline`: section
copy starts 64 to 88 px below its rule, heading to text is 16, list items 8 apart, copy to buttons
32, buttons 24 apart, table rows 40 tall. Code heights are computed from the line count so they
land on the baseline too.

Under 1024 the grid drops to 4 columns, margin 12 and inset 16, the header to 56px, and every
section stacks into one ruled column; "Documentation" becomes "Docs", GitHub becomes an icon and
Releases is hidden. The tablet is the phone layout stretched.

Docs: a sticky 72px header, a 300px sidebar, a 696px content column (648px of text after its 24px
padding) and a 288px "On this page" column at wide widths.

## Elevation & Depth

Flat. No drop shadows anywhere on home, and the docs theme's shadows are switched off. Box shadows
exist only to draw 1px ink lines (section rules, outline buttons, command rows, status pills) and
the 2px inset bar of the current docs page. Hierarchy comes from the ink rules, the panel ground and
the single inverted ink block. Depth appears only inside the isometric hero drawing.

## Shapes

Square everywhere on home (`rounded.none`). The docs keep two leftovers from their theme: the code
copy button at 6px and the pager key caps at 5px. Lines are 1px; 2px only for the focus ring, the
current sidebar item's bar and the "On this page" rail.

## Motion & Micro-interaction

Hovers are instant on home (`hover`): the dark button goes to ink hover, the outline button and the
command rows fill with panel or panel hover, dotted link underlines turn solid. The one hover with
motion is the navigation wipe: three orange layers clip in from the bottom over 180ms, 70ms apart
(`nav-wipe`, `nav-wipe-second`, `nav-wipe-third`; 360ms in the docs). The hero drawing loops
continuously (cubes on 30 to 42 second cycles) and the three use-case diagrams run 7 second
stepped loops with 420ms typing dots: 62 running animations on home, none under
`prefers-reduced-motion`, which also turns the wipe into an instant fill. The docs use ordinary
150ms colour transitions and a 180ms cross-fade between pages. No scroll-triggered motion.

## Voice & Content Strategy

Plain and mechanical: sentences state what the thing does, properties are a bold word and one
sentence, limits are written into the page ("Not supported: ...", "Clusters are experimental.").
Sentence case, except a title-cased closing button. No exclamation marks, no badges or star
counts, no testimonials. Commands are shown runnable, with a prompt that is not copied.

## Components

- **Header** (`header`, `wordmark`, `nav-link`, `nav-fill-*`): a 144px image wordmark and three
  links 24px apart, closed by a 1px ink rule; four focusable things at 1440, three at 390.
- **Buttons** (`button-dark`, `button-outline`, `cta-action`): 48px, 24px inline padding, square,
  body type; dark is ink with white text, outline a 1px ink frame, and on the ink block a 1px white
  frame. Hover swaps the fill instantly.
- **Command row** (`install-command`): a 48px panel row in a 1px ink frame, a `$` that is not
  copied, the command in mono 12 (11 under 480) cut with an ellipsis, and the whole row is the copy
  button; hover fills panel hover.
- **Code** (`code-panel`, `code-tab`, `code-copy`): a panel with a 32px file tab cut out of a paper
  row, mono 12/16 at 16px padding (48px on the right for the 32px copy button), heights from the
  line count. Docs code is a framed figure with a paper title tab and a 28px rounded copy button.
- **Properties** (`property-lead`, `property-text`): an ink 400 word, then a muted sentence.
- **Table** (`table-head`, `table-row`, `status-*`): rows 40px with an ink rule under every row, a
  muted head in body type, the name in 400; status pills in uppercase mono, 24px, orange-filled
  when supported, white when experimental, framed in ink. Docs tables are 14/20 in a full 1px ink
  grid.
- **Cells** (`use-case-visual`, `use-case-copy`): a 272px panel drawing over its copy, three across.
- **Figures** (`figure-ground`, `figure-dot`): diagrams on panel with a dot grid (dots about 1.3px
  across on a pitch of about 15px that scales with the figure), mono labels.
- **Closing block** (`cta-block`): the only ink block, white 32/40 heading in forced lines and one
  outline button.
- **Footer** (`footer`): 64px, a 96px wordmark, five links and the parent company's mark, under an
  ink rule.
- **Docs** (`docs-*`): sticky header with a bordered search button, sidebar links 32px tall with a
  panel hover and a 2px ink bar for the current page, a 2px grey rail beside "On this page",
  breadcrumbs, page actions, pager with key caps, a skip link.
- **404** (`not-found-*`): the docs shell, a muted "404" line, a 48px title, one muted sentence and
  one dark button.

## Do's and Don'ts

- **Do** draw every rule in ink at 1px, and draw section rules without moving layout.
- **Do** keep the accent out of text, links and buttons.
- **Do** show runnable commands and real files before describing them.
- **Don't** round corners or add shadows on home.
- **Don't** expect a dark scheme on home or any semantic colour (the theme's statuses are all
  orange).

## Notes on this compilation

- Values are computed, so `font-weight` reads as requested (350, 450) even where the font renders
  its only face.
- `colors.light.rail` and `colors.light.dot` share a value; they are separate roles.
- Hover values were read after a real pointer hover; focus rings after real Tab presses (2px ink,
  offset 4px on the wordmark and 10px on home navigation links).

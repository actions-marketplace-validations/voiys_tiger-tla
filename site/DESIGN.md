---
version: alpha
name: tiger-tla.dev
description: >-
  The instrument drawing sheet. One ink, one paper, one panel; 1px ruled cells on a 12-column grid;
  IBM Plex Sans and IBM Plex Mono; radius 0; no shadows; red only for a broken rule, green only for
  a pass. Light is the primary design and dark is equally finished. Normative for tiger-tla.dev:
  site/test/design.test.ts keeps every token below equal to src/tokens.css.
colors:
  # Light is the primary design. Mode-dependent tokens sit in `light` and `dark` groups (the
  # spec's convention for adaptive themes); each name is the custom property it mirrors.
  light:
    primary: "{colors.light.ink}"
    paper: "#fcfbf8"
    panel: "#f4f2ed"
    panel-2: "#ebe8e1"
    ink: "#171612"
    ink-hover: "#33312b"
    muted: "#504d45"
    faint: "#6a675e"
    rule: "{colors.light.ink}"
    rule-soft: "#d6d2c8"
    signal: "#b3131f"
    signal-fill: "#d92534"
    pass: "#1a7343"
    focus: "{colors.light.ink}"
    on-ink: "#fcfbf8"
    block: "{colors.light.ink}"
    on-block: "{colors.light.on-ink}"
    block-btn-text: "{colors.light.ink}"
    block-btn-hover: "{colors.light.panel}"
    block-line-hover: "{colors.light.ink-hover}"
    syn-keyword: "#1b4991"
    syn-string: "#155633"
    syn-number: "#733e0f"
    syn-comment: "#4d4b46"
    syn-operator: "{colors.light.ink}"
    syn-name: "{colors.light.ink}"
  dark:
    primary: "{colors.dark.ink}"
    paper: "#121110"
    panel: "#1b1a17"
    panel-2: "#26241f"
    ink: "#f3f0e9"
    ink-hover: "#d9d5cb"
    muted: "#b5b1a7"
    faint: "#94907f"
    rule: "#c9c5ba"
    rule-soft: "#3b3933"
    signal: "#ff5c66"
    signal-fill: "#e5484d"
    pass: "#56c98a"
    focus: "{colors.dark.ink}"
    on-ink: "#121110"
    block: "{colors.dark.panel-2}"
    on-block: "{colors.dark.ink}"
    block-btn-text: "{colors.dark.on-ink}"
    block-btn-hover: "{colors.dark.ink-hover}"
    block-line-hover: "{colors.dark.panel}"
    syn-keyword: "#8ab4f8"
    syn-string: "#7fd3a0"
    syn-number: "#e5b072"
    syn-comment: "#b2afa5"
    syn-operator: "{colors.dark.ink}"
    syn-name: "{colors.dark.ink}"
typography:
  # Top level: 1024 px and wider. Groups `below-N` hold the values that apply at widths under N px.
  display:
    fontFamily: IBM Plex Sans
    fontSize: 56px
    fontWeight: 400
    lineHeight: 60px
    letterSpacing: -0.02em
  display-mono:
    fontFamily: IBM Plex Mono
    fontSize: 56px
    fontWeight: 500
    lineHeight: 60px
    letterSpacing: 0em
  h1:
    fontFamily: IBM Plex Sans
    fontSize: 40px
    fontWeight: 400
    lineHeight: 48px
    letterSpacing: -0.02em
  h2:
    fontFamily: IBM Plex Sans
    fontSize: 32px
    fontWeight: 500
    lineHeight: 40px
    letterSpacing: -0.01em
  h3:
    fontFamily: IBM Plex Sans
    fontSize: 20px
    fontWeight: 500
    lineHeight: 28px
    letterSpacing: 0em
  h4:
    fontFamily: IBM Plex Sans
    fontSize: 16px
    fontWeight: 500
    lineHeight: 24px
    letterSpacing: 0em
  lead:
    fontFamily: IBM Plex Sans
    fontSize: 20px
    fontWeight: 400
    lineHeight: 32px
    letterSpacing: 0em
  body:
    fontFamily: IBM Plex Sans
    fontSize: 16px
    fontWeight: 400
    lineHeight: 24px
    letterSpacing: 0em
  body-strong:
    fontFamily: IBM Plex Sans
    fontSize: 16px
    fontWeight: 500
    lineHeight: 24px
    letterSpacing: 0em
  prose:
    fontFamily: IBM Plex Sans
    fontSize: 17px
    fontWeight: 400
    lineHeight: 28px
    letterSpacing: 0em
  small:
    fontFamily: IBM Plex Sans
    fontSize: 14px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0em
  small-strong:
    fontFamily: IBM Plex Sans
    fontSize: 14px
    fontWeight: 500
    lineHeight: 20px
    letterSpacing: 0em
  nav-large:
    fontFamily: IBM Plex Sans
    fontSize: 20px
    fontWeight: 400
    lineHeight: 28px
    letterSpacing: 0em
  label:
    fontFamily: IBM Plex Mono
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0.06em
  code:
    fontFamily: IBM Plex Mono
    fontSize: 13px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0em
    fontFeature: '"calt" 0, "liga" 0'
  code-inline:
    fontFamily: IBM Plex Mono
    fontSize: 0.875em
    fontWeight: 400
    letterSpacing: 0em
    fontFeature: '"calt" 0, "liga" 0'
  mono-small:
    fontFamily: IBM Plex Mono
    fontSize: 12px
    fontWeight: 400
    lineHeight: 16px
    letterSpacing: 0em
  wordmark:
    fontFamily: IBM Plex Mono
    fontSize: 18px
    fontWeight: 500
    lineHeight: 24px
    letterSpacing: 0em
  below-1280:
    display:
      fontFamily: IBM Plex Sans
      fontSize: 44px
      fontWeight: 400
      lineHeight: 48px
      letterSpacing: -0.02em
    display-mono:
      fontFamily: IBM Plex Mono
      fontSize: 44px
      fontWeight: 500
      lineHeight: 48px
      letterSpacing: 0em
  below-768:
    h1:
      fontFamily: IBM Plex Sans
      fontSize: 32px
      fontWeight: 400
      lineHeight: 40px
      letterSpacing: -0.02em
    h2:
      fontFamily: IBM Plex Sans
      fontSize: 24px
      fontWeight: 500
      lineHeight: 32px
      letterSpacing: -0.01em
    lead:
      fontFamily: IBM Plex Sans
      fontSize: 18px
      fontWeight: 400
      lineHeight: 28px
      letterSpacing: 0em
  below-480:
    display:
      fontFamily: IBM Plex Sans
      fontSize: 34px
      fontWeight: 400
      lineHeight: 40px
      letterSpacing: -0.02em
    display-mono:
      fontFamily: IBM Plex Mono
      fontSize: 34px
      fontWeight: 500
      lineHeight: 40px
      letterSpacing: 0em
  below-380:
    wordmark:
      fontFamily: IBM Plex Mono
      fontSize: 16px
      fontWeight: 500
      lineHeight: 24px
      letterSpacing: 0em
rounded:
  none: 0px
spacing:
  # Each name is the custom property it mirrors. Top level: 1024 px and wider.
  s1: 4px
  s2: 8px
  s3: 16px
  s4: 24px
  s5: 32px
  s6: 48px
  s7: 64px
  s8: 96px
  frame-max: 1320px
  gutter: 24px
  inset: 32px
  cols: 12
  header-h: 64px
  cell-py: 64px
  target: 24px
  measure: 52ch
  below-1024:
    gutter: 16px
    inset: 20px
    cols: 4
    header-h: 56px
    cell-py: 48px
    target: 44px
  below-640:
    cell-py: 40px
  below-480:
    gutter: 12px
    inset: 16px
motion:
  state-change:
    duration: 0ms
    delay: 0ms
    timingFunction: linear
  page-change:
    duration: 0ms
    delay: 0ms
    timingFunction: linear
  figure-step:
    duration: 520ms
    delay: 0ms
    timingFunction: cubic-bezier(0.65, 0, 0.35, 1)
  figure-play:
    duration: 520ms
    delay: 1400ms
    timingFunction: cubic-bezier(0.65, 0, 0.35, 1)
  figure-reveal:
    duration: 300ms
    delay: 0ms
    timingFunction: cubic-bezier(0.32, 0.72, 0, 1)
components:
  # Frame and rules. A rule is drawn as a 1px (or 2px) fill: the format has no border property.
  site-frame:
    backgroundColor: "{colors.light.paper}"
    textColor: "{colors.light.ink}"
    width: "{spacing.frame-max}"
  rule-frame:
    backgroundColor: "{colors.light.rule}"
    height: 1px
  rule-frame-dark:
    backgroundColor: "{colors.dark.rule}"
    height: 1px
  rule-detail:
    backgroundColor: "{colors.light.rule-soft}"
    height: 1px
  rule-detail-dark:
    backgroundColor: "{colors.dark.rule-soft}"
    height: 1px
  rule-mark:
    backgroundColor: "{colors.light.ink}"
    width: 2px
  cell:
    backgroundColor: "{colors.light.paper}"
    textColor: "{colors.light.ink}"
    padding: "{spacing.cell-py}"
  cell-tight:
    padding: "{spacing.s5}"
  cell-panel:
    backgroundColor: "{colors.light.panel}"
    textColor: "{colors.light.ink}"
  cell-ink:
    backgroundColor: "{colors.light.block}"
    textColor: "{colors.light.on-block}"
  cell-ink-dark:
    backgroundColor: "{colors.dark.block}"
    textColor: "{colors.dark.on-block}"
  # Shell
  header:
    backgroundColor: "{colors.light.paper}"
    textColor: "{colors.light.ink}"
    height: "{spacing.header-h}"
    padding: "{spacing.inset}"
  wordmark:
    textColor: "{colors.light.ink}"
    typography: "{typography.wordmark}"
  nav-link:
    textColor: "{colors.light.ink}"
    typography: "{typography.body}"
    height: 44px
  search-button:
    textColor: "{colors.light.ink}"
    typography: "{typography.body}"
    height: 40px
    padding: 12px
  search-button-hover:
    backgroundColor: "{colors.light.panel}"
    textColor: "{colors.light.ink}"
  icon-button:
    textColor: "{colors.light.ink}"
    size: 40px
  menu-button:
    textColor: "{colors.light.ink}"
    typography: "{typography.body}"
    height: 44px
    padding: "{spacing.s3}"
  drawer:
    backgroundColor: "{colors.light.paper}"
    textColor: "{colors.light.ink}"
  drawer-link:
    textColor: "{colors.light.ink}"
    typography: "{typography.nav-large}"
    height: 56px
    padding: "{spacing.s3}"
  drawer-link-hover:
    backgroundColor: "{colors.light.panel}"
    textColor: "{colors.light.ink}"
  search-dialog:
    backgroundColor: "{colors.light.paper}"
    textColor: "{colors.light.ink}"
    width: 640px
  search-option-active:
    backgroundColor: "{colors.light.panel}"
    textColor: "{colors.light.ink}"
  footer:
    backgroundColor: "{colors.light.paper}"
    textColor: "{colors.light.ink}"
    padding: "{spacing.s6}"
  footer-bar:
    textColor: "{colors.light.muted}"
    typography: "{typography.mono-small}"
    height: 64px
  not-found:
    backgroundColor: "{colors.light.block}"
    textColor: "{colors.light.on-block}"
    typography: "{typography.display-mono}"
  skip-link:
    backgroundColor: "{colors.light.ink}"
    textColor: "{colors.light.on-ink}"
  # Text
  lead:
    textColor: "{colors.light.muted}"
    typography: "{typography.lead}"
  heading-second:
    textColor: "{colors.light.muted}"
  label:
    textColor: "{colors.light.muted}"
    typography: "{typography.label}"
  prose:
    textColor: "{colors.light.ink}"
    typography: "{typography.prose}"
    width: "{spacing.measure}"
  inline-code:
    textColor: "{colors.light.ink}"
    typography: "{typography.code-inline}"
  kbd:
    textColor: "{colors.light.muted}"
    typography: "{typography.mono-small}"
  mark:
    backgroundColor: "{colors.light.panel-2}"
    textColor: "{colors.light.ink}"
  selection:
    backgroundColor: "{colors.light.ink}"
    textColor: "{colors.light.paper}"
  link:
    textColor: "{colors.light.ink}"
    typography: "{typography.body}"
  # Buttons: two weights and a quiet text action. Nothing else looks like a button.
  button-solid:
    backgroundColor: "{colors.light.ink}"
    textColor: "{colors.light.on-ink}"
    typography: "{typography.body}"
    rounded: "{rounded.none}"
    height: 44px
    padding: 20px
  button-solid-hover:
    backgroundColor: "{colors.light.ink-hover}"
    textColor: "{colors.light.on-ink}"
  button-solid-dark:
    backgroundColor: "{colors.dark.ink}"
    textColor: "{colors.dark.on-ink}"
  button-solid-hover-dark:
    backgroundColor: "{colors.dark.ink-hover}"
    textColor: "{colors.dark.on-ink}"
  button-line:
    textColor: "{colors.light.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.none}"
    height: 44px
    padding: 20px
  button-line-hover:
    backgroundColor: "{colors.light.panel}"
    textColor: "{colors.light.ink}"
  button-text:
    textColor: "{colors.light.ink}"
    typography: "{typography.body}"
    height: 44px
    padding: 0px
  button-disabled:
    textColor: "{colors.light.faint}"
  button-solid-on-ink:
    backgroundColor: "{colors.light.on-block}"
    textColor: "{colors.light.block-btn-text}"
  button-solid-on-ink-hover:
    backgroundColor: "{colors.light.block-btn-hover}"
    textColor: "{colors.light.block-btn-text}"
  button-line-on-ink:
    textColor: "{colors.light.on-block}"
  button-line-on-ink-hover:
    backgroundColor: "{colors.light.block-line-hover}"
    textColor: "{colors.light.on-block}"
  button-solid-on-ink-dark:
    backgroundColor: "{colors.dark.on-block}"
    textColor: "{colors.dark.block-btn-text}"
  button-solid-on-ink-hover-dark:
    backgroundColor: "{colors.dark.block-btn-hover}"
    textColor: "{colors.dark.block-btn-text}"
  button-line-on-ink-hover-dark:
    backgroundColor: "{colors.dark.block-line-hover}"
    textColor: "{colors.dark.on-block}"
  copy-button:
    textColor: "{colors.light.ink}"
    size: 44px
  copy-button-hover:
    backgroundColor: "{colors.light.panel-2}"
    textColor: "{colors.light.ink}"
  copy-tip:
    backgroundColor: "{colors.light.panel}"
    textColor: "{colors.light.ink}"
  # Commands and code
  command-row:
    backgroundColor: "{colors.light.panel}"
    textColor: "{colors.light.ink}"
    typography: "{typography.code}"
    height: 48px
  command-prompt:
    backgroundColor: "{colors.light.panel}"
    textColor: "{colors.light.muted}"
    padding: "{spacing.s3}"
  code-block:
    backgroundColor: "{colors.light.panel}"
    textColor: "{colors.light.ink}"
    typography: "{typography.code}"
    padding: "{spacing.s3}"
  code-bar:
    backgroundColor: "{colors.light.panel}"
    textColor: "{colors.light.ink}"
    typography: "{typography.mono-small}"
    height: 32px
    padding: "{spacing.s3}"
  code-line-number:
    backgroundColor: "{colors.light.panel}"
    textColor: "{colors.light.faint}"
  code-line-mark:
    backgroundColor: "{colors.light.panel-2}"
    textColor: "{colors.light.ink}"
  code-line-violated:
    backgroundColor: "{colors.light.panel-2}"
    textColor: "{colors.light.signal}"
  code-flag:
    textColor: "{colors.light.signal}"
    typography: "{typography.label}"
  terminal-block:
    backgroundColor: "{colors.light.panel}"
    textColor: "{colors.light.ink}"
    typography: "{typography.code}"
  terminal-prompt:
    backgroundColor: "{colors.light.panel}"
    textColor: "{colors.light.muted}"
  syntax-keyword:
    backgroundColor: "{colors.light.panel}"
    textColor: "{colors.light.syn-keyword}"
  syntax-string:
    backgroundColor: "{colors.light.panel}"
    textColor: "{colors.light.syn-string}"
  syntax-number:
    backgroundColor: "{colors.light.panel}"
    textColor: "{colors.light.syn-number}"
  syntax-comment:
    backgroundColor: "{colors.light.panel}"
    textColor: "{colors.light.syn-comment}"
  syntax-keyword-dark:
    backgroundColor: "{colors.dark.panel}"
    textColor: "{colors.dark.syn-keyword}"
  syntax-string-dark:
    backgroundColor: "{colors.dark.panel}"
    textColor: "{colors.dark.syn-string}"
  syntax-number-dark:
    backgroundColor: "{colors.dark.panel}"
    textColor: "{colors.dark.syn-number}"
  syntax-comment-dark:
    backgroundColor: "{colors.dark.panel}"
    textColor: "{colors.dark.syn-comment}"
  # Tables, lists, notes, tags
  table:
    textColor: "{colors.light.ink}"
    typography: "{typography.body}"
  table-head:
    textColor: "{colors.light.muted}"
    typography: "{typography.label}"
    padding: 12px
  table-row:
    textColor: "{colors.light.ink}"
    typography: "{typography.body}"
    height: 44px
    padding: 12px
  table-caption:
    textColor: "{colors.light.muted}"
    typography: "{typography.small}"
  bar:
    backgroundColor: "{colors.light.panel}"
    height: 12px
  bar-ours:
    backgroundColor: "{colors.light.ink}"
    height: 12px
  points-lead:
    textColor: "{colors.light.ink}"
    typography: "{typography.body-strong}"
  points-body:
    textColor: "{colors.light.muted}"
    typography: "{typography.body}"
  ruled-row:
    height: 44px
    padding: 12px
  callout:
    textColor: "{colors.light.ink}"
    padding: "{spacing.s3}"
  tag:
    textColor: "{colors.light.ink}"
    typography: "{typography.label}"
    rounded: "{rounded.none}"
    height: 24px
  tag-violated:
    textColor: "{colors.light.signal}"
    typography: "{typography.label}"
    height: 24px
  tag-pass:
    textColor: "{colors.light.pass}"
    typography: "{typography.label}"
    height: 24px
  # Form controls: 44px, ink frame, hover panel, the one focus ring.
  input:
    backgroundColor: "{colors.light.paper}"
    textColor: "{colors.light.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.none}"
    height: 44px
    padding: 12px
  input-hover:
    backgroundColor: "{colors.light.panel}"
    textColor: "{colors.light.ink}"
  input-placeholder:
    backgroundColor: "{colors.light.paper}"
    textColor: "{colors.light.faint}"
  input-disabled:
    textColor: "{colors.light.faint}"
  select:
    backgroundColor: "{colors.light.paper}"
    textColor: "{colors.light.ink}"
    typography: "{typography.body}"
    height: 44px
    padding: 12px
  field-label:
    textColor: "{colors.light.ink}"
    typography: "{typography.small-strong}"
  field-hint:
    textColor: "{colors.light.muted}"
    typography: "{typography.small}"
  field-error:
    textColor: "{colors.light.ink}"
    typography: "{typography.small}"
  checkbox:
    backgroundColor: "{colors.light.paper}"
    rounded: "{rounded.none}"
    size: 20px
  checkbox-checked:
    backgroundColor: "{colors.light.ink}"
    textColor: "{colors.light.paper}"
    size: 20px
  radio:
    backgroundColor: "{colors.light.paper}"
    rounded: "{rounded.none}"
    size: 20px
  radio-checked:
    backgroundColor: "{colors.light.paper}"
    textColor: "{colors.light.ink}"
    size: 20px
  range-track:
    backgroundColor: "{colors.light.rule}"
    height: 1px
  range-thumb:
    backgroundColor: "{colors.light.ink}"
    rounded: "{rounded.none}"
    size: 16px
  details-summary:
    textColor: "{colors.light.ink}"
    typography: "{typography.h4}"
    height: 44px
  details-summary-hover:
    backgroundColor: "{colors.light.panel}"
    textColor: "{colors.light.ink}"
  tab:
    textColor: "{colors.light.muted}"
    typography: "{typography.body}"
    height: 44px
    padding: "{spacing.s3}"
  tab-hover:
    backgroundColor: "{colors.light.panel}"
    textColor: "{colors.light.ink}"
  tab-selected:
    textColor: "{colors.light.ink}"
  # The figure plate (src/figures/figures.css, markup from src/figures/runtime/chrome.ts)
  figure-plate:
    backgroundColor: "{colors.light.panel}"
    textColor: "{colors.light.ink}"
    padding: "{spacing.s3}"
  figure-corner:
    textColor: "{colors.light.muted}"
    typography: "{typography.label}"
  figure-readout:
    textColor: "{colors.light.ink}"
    typography: "{typography.label}"
  figure-says:
    textColor: "{colors.light.ink}"
    typography: "{typography.body}"
  figure-caption:
    textColor: "{colors.light.muted}"
    typography: "{typography.small}"
  figure-violation:
    backgroundColor: "{colors.light.signal-fill}"
  figure-violation-dark:
    backgroundColor: "{colors.dark.signal-fill}"
  figure-pass:
    backgroundColor: "{colors.light.pass}"
  figure-segment:
    textColor: "{colors.light.ink}"
    typography: "{typography.body}"
    height: 44px
  figure-segment-pressed:
    backgroundColor: "{colors.light.panel-2}"
    textColor: "{colors.light.ink}"
  figure-play-button:
    width: 104px
    height: 44px
  figure-step:
    textColor: "{colors.light.muted}"
    typography: "{typography.small}"
    padding: 12px
  figure-step-current:
    textColor: "{colors.light.ink}"
  # Allowed text-on-ground pairs, both themes. The linter checks each for WCAG AA.
  pair-ink-on-paper:
    backgroundColor: "{colors.light.paper}"
    textColor: "{colors.light.ink}"
  pair-muted-on-paper:
    backgroundColor: "{colors.light.paper}"
    textColor: "{colors.light.muted}"
  pair-faint-on-paper:
    backgroundColor: "{colors.light.paper}"
    textColor: "{colors.light.faint}"
  pair-signal-on-paper:
    backgroundColor: "{colors.light.paper}"
    textColor: "{colors.light.signal}"
  pair-pass-on-paper:
    backgroundColor: "{colors.light.paper}"
    textColor: "{colors.light.pass}"
  pair-ink-on-panel:
    backgroundColor: "{colors.light.panel}"
    textColor: "{colors.light.ink}"
  pair-muted-on-panel:
    backgroundColor: "{colors.light.panel}"
    textColor: "{colors.light.muted}"
  pair-faint-on-panel:
    backgroundColor: "{colors.light.panel}"
    textColor: "{colors.light.faint}"
  pair-signal-on-panel:
    backgroundColor: "{colors.light.panel}"
    textColor: "{colors.light.signal}"
  pair-pass-on-panel:
    backgroundColor: "{colors.light.panel}"
    textColor: "{colors.light.pass}"
  pair-ink-on-panel-2:
    backgroundColor: "{colors.light.panel-2}"
    textColor: "{colors.light.ink}"
  pair-faint-on-panel-2:
    backgroundColor: "{colors.light.panel-2}"
    textColor: "{colors.light.faint}"
  pair-signal-on-panel-2:
    backgroundColor: "{colors.light.panel-2}"
    textColor: "{colors.light.signal}"
  pair-on-ink-on-ink:
    backgroundColor: "{colors.light.ink}"
    textColor: "{colors.light.on-ink}"
  pair-ink-on-paper-dark:
    backgroundColor: "{colors.dark.paper}"
    textColor: "{colors.dark.ink}"
  pair-muted-on-paper-dark:
    backgroundColor: "{colors.dark.paper}"
    textColor: "{colors.dark.muted}"
  pair-faint-on-paper-dark:
    backgroundColor: "{colors.dark.paper}"
    textColor: "{colors.dark.faint}"
  pair-signal-on-paper-dark:
    backgroundColor: "{colors.dark.paper}"
    textColor: "{colors.dark.signal}"
  pair-pass-on-paper-dark:
    backgroundColor: "{colors.dark.paper}"
    textColor: "{colors.dark.pass}"
  pair-ink-on-panel-dark:
    backgroundColor: "{colors.dark.panel}"
    textColor: "{colors.dark.ink}"
  pair-muted-on-panel-dark:
    backgroundColor: "{colors.dark.panel}"
    textColor: "{colors.dark.muted}"
  pair-faint-on-panel-dark:
    backgroundColor: "{colors.dark.panel}"
    textColor: "{colors.dark.faint}"
  pair-signal-on-panel-dark:
    backgroundColor: "{colors.dark.panel}"
    textColor: "{colors.dark.signal}"
  pair-pass-on-panel-dark:
    backgroundColor: "{colors.dark.panel}"
    textColor: "{colors.dark.pass}"
  pair-ink-on-panel-2-dark:
    backgroundColor: "{colors.dark.panel-2}"
    textColor: "{colors.dark.ink}"
  pair-faint-on-panel-2-dark:
    backgroundColor: "{colors.dark.panel-2}"
    textColor: "{colors.dark.faint}"
  pair-signal-on-panel-2-dark:
    backgroundColor: "{colors.dark.panel-2}"
    textColor: "{colors.dark.signal}"
  pair-on-ink-on-ink-dark:
    backgroundColor: "{colors.dark.ink}"
    textColor: "{colors.dark.on-ink}"
---

# tiger-tla.dev

<!-- Normative for tiger-tla.dev. The front matter mirrors src/tokens.css; site/test/design.test.ts
     fails when they differ. `bun run design:check` runs the official linter on this file and on
     design/workerd.DESIGN.md (the reference). -->

## Overview

The site is an **instrument drawing sheet**: the technical manual of a precision instrument,
printed on one stock and lettered in one hand. It explains `ttla`, a TLA+ model checker, to an
engineer who can code and has never met the field, and it shows the real thing before it
describes it: commands you can copy, a spec that runs, the checker's own output, and small
isometric machines you can step through, one numbered plate at a time.

A page is a sheet of ruled cells. Two full-height 1px ink rules mark the sheet's edges; every
section is a cell closed on top by a 1px ink rule; cells side by side meet at a 1px ink rule. Inside
that frame there is one ink (`ink`), one paper (`paper`) and one panel (`panel`) for anything that
is material: code, commands, figure plates. Hierarchy comes from size and tone, never from weight
or colour. The density is a manual's, not a magazine's: one idea per cell, few things per screen,
generous inset, nothing decorative.

Light is the primary design. Dark is a real second theme, equally finished, not an inversion.
Both are fixed by the tokens; the prose says how to use them.

## Colors

One ink, one paper, one panel. The tokens sit in two groups, `light` and `dark`, with the same names
in each (the spec's convention for adaptive themes); each name is the custom property in
`src/tokens.css` it mirrors, so `colors.dark.signal` is `--signal` under `[data-theme="dark"]`.
`primary` is the spec's role name and is the ink: there is no other primary colour. A token that is
a reference (`rule`, `focus`, `syn-operator`, `syn-name`) is a `var(--ink)` alias in the CSS, and
changes with the ink.

- **Paper** (`paper`) is the page and every cell.
- **Panel** (`panel`) is the ground of anything material: command rows, code and terminal blocks,
  figure plates, a `cell--panel`. **Panel 2** (`panel-2`) is hover or pressed on a panel, a marked
  code line, a `<mark>`. Muted text never sits on panel 2.
- **Ink** (`ink`) carries all text that states something, every frame rule, solid buttons, the 2px
  marks (selected tab, marked line, current page) and the focus ring. **Ink hover** (`ink-hover`)
  is a solid button under the pointer, and nothing else.
- **Muted** (`muted`) is elaboration: leads, labels, captions, table heads, the second line of a
  heading. **Faint** (`faint`) is tertiary: line numbers, placeholders, link underlines at rest,
  off controls. Two text tones carry the page; faint is never body text.
- **Rule** (`rule`) is the frame line: cells, the sheet's edges, table tops and bottoms, control
  borders (a control's edge needs 3:1). **Rule soft** (`rule-soft`) is the detail line: table rows,
  list separators, the code bar's underline. It is decorative and never the only carrier of
  meaning. In dark the frame rule is a step below the ink (`#c9c5ba`) so text stays the brightest
  thing.
- **Signal** (`signal`) means a rule was broken, and nothing else: the `violated` tag, the word on a
  violated code line, its 2px bar, an invalid field's border, a figure's red digits.
  **Signal fill** (`signal-fill`) is the same meaning as a fill (a figure's lamp), always with an ink
  outline or a word beside it. Red is never a link, a button, a heading, a hover, an icon, a logo or
  a warning.
- **Pass** (`pass`) means a check passed, and nothing else: the `pass` tag and a figure's green.
  Red and green colour tags and single words only; the sentence that explains a verdict stays ink.
- **On ink** (`on-ink`) is text on ink: a solid button's label, the skip link.
- **Block** (`block`, `on-block`, `block-btn-text`, `block-btn-hover`, `block-line-hover`) is the
  one ink block per page. In light it is the ink inverted (ink ground, on-ink text, the button pair
  inverted). In dark it is composed, not inverted: a `panel-2` ground with ink text and the button
  pair as on paper, so the block stays the heaviest mass on the page without being the brightest.
- **Syntax** (`syn-*`) is the only other hue on the site and stays muted: keyword, string, number
  and comment, each at least 7:1 (AAA: code is content) on panel and panel 2 in its theme;
  operators and names are ink. Line numbers are not content and stay at 4.5:1.

The `pair-*` components list every text-on-ground pairing the site allows; the linter checks each
for WCAG AA in both themes, and `src/ui/contrast.test.ts` holds the stricter rule (body and muted
text at 7:1 on paper and panel). Print swaps every colour for black on white.

## Typography

Two families from one design, so the sheet is lettered in one hand: **IBM Plex Sans** for reading
and **IBM Plex Mono** for anything the machine says or a reader types: code, commands, labels,
figure corners, the wordmark. Sans uses weights 400 and 500 only, mono 400 and 500. Both are
self-hosted woff2 subsets with metric-matched fallbacks so nothing reflows when they arrive; no
page requests a font from anywhere else.

- **Display** (home H1) and **H1** are 400 with -0.02em tracking: large type is light, not bold.
  **H2** and **H3** are 500. Sizes step 56, 40, 32, 20, 16 at desktop; headings use
  `text-wrap: balance` and never a fixed height. `heading(..., { second })` adds a muted second
  line at the same size.
- **Lead** is muted at 20/32 under an H1 or a section's H2; a product name inside it is ink 500.
- **Body** is 16/24. **Prose** (docs and learn articles) is 17/28 capped at the measure. **Small**
  (14/20) is captions, hints, table captions.
- **Label** is mono 12/16, 500, uppercase, 0.06em: eyebrows, table heads, plate corners, tags, the
  violated-line flag. It is the only uppercase text on the site.
- **Code** is mono 13/20 with ligatures and contextual alternates off. **Inline code** is mono at
  0.875em, ink, no background, and never breaks at a hyphen.
- **Mono small** (12/16, 400) is the code bar's file name, `kbd` and the footer line.
- Hierarchy from size and tone: a bold lead-in is ink at 500 against a muted sentence. 12px is the
  floor. Sentence case everywhere except Label.

Groups `below-1280`, `below-768`, `below-480` and `below-380` hold the values that apply under
that width; a role absent from a group keeps its wider value.

## Layout

**The frame.** The sheet is centred at `frame-max` (1320px) with a `gutter` outside it, and its two
edges are full-height 1px ink rules. The header (not sticky) sits on the sheet's top rule; the
footer closes it.

**Cells.** A section is a `cell`: a 1px ink rule on top that overlaps the rule above by 1px (rules
never double), `cell-py` above and below, `inset` left and right, and a grid of `cols` columns
whose gap is twice the inset, so a column gap is centred on the same line as a split between two
cells. Children of a cell are 32px apart. `cell--tight` uses 32px top and bottom; `cell--flush` has
no padding; `cell--panel` is a panel ground; `cell--ink` is the one inverted block per page.

**Cell rows.** `cellRow` puts cells side by side on an ink ground with 1px gaps, so they meet at a
1px ink rule; spans sum to 12. Rows stack below 1024; `quad` rows go 2 by 2 from 640 to 1023.
Columns inside a cell (`col(from, to)`) apply at 1024 and wider and run full width below.

**Spacing.** Every space is one of `s1` to `s8` (4, 8, 16, 24, 32, 48, 64, 96); line heights sit on
4px. Vertical rhythm inside a flow: label to heading 16; H1 to lead 24; H2 to body 24; paragraphs
and points 16; text to buttons or command rows 32; command row to command row 8; a code block to
its note 12. Rows of a table or ruled list are at least 44px with 12px block padding. Prose is
capped at `measure`; tables, code and rows are not.

**Breakpoints.** 1024 is the main one: 12 columns become 4, the gutter, inset, header height and
cell padding shrink, cell rows stack, and the header hands its tools to the drawer. Below 1280 the
display size steps down; below 768 the H1, H2 and lead do; below 640 cells tighten, tables either
scroll or stack, and a violated line's note takes its own row; below 480 the gutter and inset
shrink again and plate corners stack in pairs; below 380 the wordmark shrinks and Playground
leaves the header for the drawer.

**Targets.** Every interactive target is at least `target`: 24px at desktop, 44px below 1024. The
kit draws controls at 44px everywhere anyway.

**The served page is the first frame.** The Worker renders each route by rendering the App itself
(`src/server/render.ts`), the same views the browser hydrates, so with scripting on, the served
markup is the app's first frame and must already have its final layout: every control in its
place (inert until mount), every box its final size. No layout may differ between the Worker's
markup and the mounted app. Nothing keys on `.edge-fallback`; a variant for readers without
JavaScript goes under `@media (scripting: none)` and nowhere else. Boxes that change content
(figure sentences, tab panels, variant captions) reserve the size of their largest state, so
stepping or switching moves nothing below.

## Elevation & Depth

None. There are no shadows, no blur, no layered surfaces and no z-axis in the chrome. Hierarchy is
drawn: ink rules frame cells, soft rules divide inside them, the panel ground marks material
things, and the one ink block per page is the heaviest mass. Where CSS uses `box-shadow` it is to
draw a 1px or 2px line (an invalid field's second edge, a marked line's bar), never to lift
anything. The drawer is a full paper sheet and the search dialog sits on an 80% paper backdrop, framed by a
1px ink rule. Depth exists
only inside the figures, where the machines are isometric drawings shaded by a ramp of the plate's
own tones.

## Shapes

Every corner is square: `rounded.none` is the only radius, on buttons, inputs, checkboxes, the
radio's dot, the range thumb, tags, plates, dialogs and the third-party editor's tooltips. A
drawing sheet has ruled corners, and a single radius keeps the rules continuous where cells meet.
Lines are 1px (frame and detail) or 2px (marks and the focus ring). The only drawn shapes are the
details plus and minus, the checkbox tick, the select's chevron and the theme box, all from 1px or
2px lines.

## Motion & Micro-interaction

Nothing moves on its own and nothing moves for decoration. Hovers are instant (`state-change`):
a fill or an underline colour swaps with no transition. Pages change inside a View Transition with
no animation (`page-change`), so a route swap is atomic. The header is not sticky and nothing
scrolls by itself.

The only animation is a figure moving between two steps, and only when the reader asks: a step
eases over `figure-step` (520ms, cubic in-out, computed by the stepper in script; the
`cubic-bezier(0.65, 0, 0.35, 1)` given is its CSS equivalent), Play advances every 1400ms
(`figure-play`, the first step after 700ms) and stops at the end, and a part that appears or goes
fades over `figure-reveal` (300ms). A figure opens on its last step, so the violation is visible
without a click. Under `prefers-reduced-motion`, and while a figure is offscreen, steps land at
once and every transition and animation is cut to 0. The vendored kit ships flow and pulse loops;
no figure uses them.

## Voice & Content Strategy

- **Tone:** bold, plain, mechanical. Lead with the confident claim in simple words and link to the
  receipts; state the mechanism, not a feeling. "The fastest TLA+ model checker." is the headline,
  always within reach of a link to the benchmarks. No filler, no hollow adjectives, no
  exclamation marks, no emoji, no rhetorical questions (a heading may be the reader's own question
  when the cell answers it). Never "we" or "our".
- **Numbers:** no benchmark numerals, run dates, measured versions or fine print on any page but
  the benchmarks page; there every number carries its unit, date and conditions. Every product
  fact is rendered from `src/facts.ts`, every trace from the real checker, never typed.
- **Never mention** telemetry, network calls or outbound connections, on any page or agent file.
- **One word per thing:** `ttla` in prose and commands, `tiger-tla` only as the wordmark, package
  and repository. Home says snapshot, server, ticket, save, app; learn, docs and the playground say
  state. A term of art gets a plain gloss in the sentence that first uses it on each page ("a rule
  that must hold in every state (TLA+ calls it an invariant)").
- **Capitalisation:** sentence case for headings, buttons and labels' words; Label role is
  uppercase by CSS only. An H1 or H2 that is not a full sentence takes no full stop.
- **Sentences:** under 16 words on average, one claim each, written for someone who can code a
  little. Code in prose is inline code. TLA+ is set with the raised plus (`withTlaPlus`) in visible
  text, plain in titles and anything an agent reads.
- **Actions:** a verb naming the outcome ("Copy command", "Check", "Reload"). Copy says "Copied."
  and, on failure, selects the text and names the keyboard shortcut.
- **States:** loading is one line of muted text (no spinner); an error is a ruled cell with the
  message and a Reload button; the 404 says there is no page at the path and offers three links.
- Every visible string lives in a `copy.ts` module or the figure models, shared by the Worker and
  the app.

## Components

Every component is an Effect UI view in `src/components/ui/` (see its README). `kitFor(h)`
(`kit.ts`, the shared `makeKit` of `src/ui/kit.ts` over Effect UI's `h`) draws the static parts;
each interactive part is a module of its own over `effect/ui/kit`: `Button`, `Tabs`, `Checkbox`,
`Input` and `Select` (`Field.ts`), `CopyButton`, `Dialog`, `Palette`, `Drawer`, `FigureHost` and
`TrackOverflow`. The shell (header, drawer, search, footer, 404) is `src/components/shell/`, its
link tables `src/layout.ts`. All of it is styled once in `src/tokens.css`; the figure plate is
`src/figures/runtime/chrome.ts` in a `FigureHost`, styled by `src/figures/figures.css`. Pages
compose them and never restyle a `ui-*` class (a page class may add layout only). States everywhere:
hover is `panel` (or `panel-2` on a panel), focus is a 2px `focus` outline at 2px offset (3px on
links, -2px inside filled rows, `on-ink` on the ink block), disabled is faint content with a solid
soft rule, never removed and never dashed.

- **Cell, cell row, col, flow, stack, actions** (`cell`, `rule-frame`): the frame and its rhythm.
  Use a cell per idea; never nest cells. Put text in a `flow` or a `col`.
- **Ink block** (`cell-ink`): the closing call to action and the 404. One per page. Buttons and
  links take the block's tokens (`button-solid-on-ink`, `button-line-on-ink`): inverted on paper,
  composed on panel 2 in dark (`cell-ink-dark`), framed by the grid's rules.
- **Header** (`header`, `wordmark`, `nav-link`, `search-button`, `icon-button`): wordmark, Learn,
  Docs, Playground, Downloads, then Search (with its key hint), the theme toggle and GitHub. The
  current page carries a 2px ink underline and `aria-current`; hover a 1px ink underline. Below
  1024: wordmark, Docs, Playground and Menu (`menu-button`), which opens the drawer. `Shell.ts`.
- **Drawer** (`drawer`, `drawer-link`): `Drawer`, a full-screen modal dialog below 1024 with the
  same frame; links are 56px rows between soft rules; the current one carries a 2px ink bar.
- **Search** (`search-dialog`, `search-option-active`): `Palette` in its search layout
  (`src/components/shell/Search.ts`): 640px, 1px ink frame on a paper backdrop; the field is the
  head row, then the filters, the count and the list; the active option is panel with an ink bar;
  matches are a `mark`.
- **Dialog**: `Dialog` (and `Palette` in its titled layout, for a picker): a 640px paper frame in a
  1px ink frame, from the top over a paper backdrop; a 56px head row with the title and Close above
  a rule; the frame scrolls, never the page. Below 640 it is a sheet over the whole screen.
- **Footer** (`footer`, `footer-bar`): three link groups under a Label each, then a 64px bar with
  the version line in mono small. Two columns below 1024, one below 360.
- **Buttons** (`button-solid`, `button-line`, `button-text`): `Button` with its `variant`. 44px,
  20px inline padding, square. One solid button per screen; line for the second action; text (an
  underlined ink word, no box) for quiet page actions. Not for toggles (a segmented control or a tab
  is). Hover: solid to `ink-hover`, line to `panel`, text underline to ink. Disabled: faint label,
  soft rule, and still a tab stop (`aria-disabled`).
- **Link** (`link`): ink with a 1px `faint` underline at 3px offset; hover turns the underline ink.
  External links get a drawn arrow and a hidden "(external)".
- **Command row** (`command-row`, `command-prompt`, `copy-button`): a panel row in a 1px ink frame,
  48px min, a `$` (or `PS>`) prompt that is not copied, the command in code type, and a separate
  44px `CopyButton`. Commands wrap between arguments, and inside an argument only after a `/`;
  never an ellipsis. Not for output (use a terminal block).
- **Code block** (`code-block`, `code-bar`, `code-line-*`, `code-flag`, `syntax-*`): panel in a 1px
  ink frame, a 32px bar (44px below 1024) with the file name and the copy button, closed by a soft
  rule; the code scrolls sideways and never wraps; heights land on the 8px grid. A marked line has a
  2px ink bar on panel 2; a violated line a 2px signal bar and the flag word in signal after the
  code (on its own row when it does not fit). Line numbers are faint and not copied.
- **Terminal block** (`terminal-block`): a code block whose bar is the command; output verbatim.
- **Table** (`table`, `table-head`, `table-row`, `table-caption`): a real table with a caption, ink
  rules top and bottom, soft rules between rows, a Label-style muted head. Numbers right-aligned
  in tabular figures. Below 640 it scrolls in a focusable region or stacks its rows. Not for
  layout. A table that closes a cell may bleed to the cell's edges (`.ui-table--bleed`).
- **Bar table** (`bar`, `bar-ours`): bars instead of numerals, 12px tall, outlined on panel; ours is
  solid ink. Used where a page may not print numbers.
- **Points** (`points-lead`, `points-body`): a list of an ink 500 lead-in and a muted sentence, 16px
  apart. **Ruled list** (`ruled-row`): rows between ink rules with soft rules inside.
- **Callout** (`callout`): a note between two ink rules, opened by its Label word. No colour: a
  callout is not a warning light.
- **Tag** (`tag`, `tag-violated`, `tag-pass`): 24px, Label type, 1px frame in the text colour, no
  fill. The only place besides single words where red or green appear.
- **Text roles**: `heading`, `lead`, `small`, `label`, `prose`, inline `code`, `kbd`, `mark`.
- **Form controls** (`input`, `select`, `checkbox`, `radio`, `range-*`, `details-summary`, `tab`):
  44px, 1px `rule` frame (never `rule-soft`), paper ground, hover panel. `Input`, `Select` and
  `Checkbox` are native controls the Model drives. A field always has a visible label
  (`field-label`), an optional hint (`field-hint`) and an error sentence; invalid adds a signal
  border. Checkbox and radio are square; the radio's mark is a square dot. The range is a 1px track
  with a 16px square thumb. Details is a 44px summary between soft rules with a drawn plus. `Tabs`
  are a ruled strip; the selected tab carries a 2px ink bar and `aria-selected`; `equalHeight` keeps
  every panel as tall as the tallest. Without JavaScript the tab row hides and every panel shows
  under its title.
- **Figure plate** (`figure-plate`, `figure-corner`, `figure-readout`, `figure-says`,
  `figure-caption`, `figure-segment`, `figure-step`): drawn in a `FigureHost` (`tiger-figure`),
  which the Worker serves already holding the plate's first frame. A panel plate in a 1px ink frame
  with four Label corners (Fig n, title, hint, readout in ink), the stage, the sentence for the
  current step in body ink, then a controls row (transport, one counter, a segmented variant switch
  whose pressed half is panel 2 with a 2px ink bar) above a soft rule, and the caption and legend as
  real text. Red only for the violation (`figure-violation`), green only for a pass. No words in the
  drawing. Not for decoration: a figure is a machine driven by a real trace.
- **Copy button, skip link, live region, sr-only**: `CopyButton` is 44px (32 in a desktop code bar)
  and announces into the shared status region; the skip link is the first tab stop.

## Page sections

The recurring blocks a page is assembled from. A new page is built from these, not invented.

- **Hero.** A cell row of two cells (6 + 6): copy left (label, the H1 at display size with its muted
  second line, lead, one solid button, one line linking the receipts), a figure on a panel cell
  right, and a full-width cell under the copy for the command row and its small note. Below 1024
  the order is label, H1, lead, button, figure, then the rest. Other pages' heroes are a single
  cell: label, H1, lead.
- **Figure cell.** Copy in 5 columns and a plate in 7 (or the reverse), in one cell or a cell row;
  the step list (`FigureSteps`, `src/figures/steps.ts`) may follow the plate where the page has
  room. Below 1024 the first point comes before the plate.
- **Explain cell.** Two columns: points or prose on one side (5 columns), the artifact on the other
  (7): a tabbed pair of files, a terminal block, a code block with its line marked. Below 1024 the
  words come first.
- **Comparison cell.** Four equal text cells in a `quad` row (2 by 2 from 640, stacked below), each
  an H3 and two sentences; or a heading and two sentences beside a bar table.
- **Ruled table cell.** A heading, one sentence, a table that bleeds to the cell's edges. The docs
  and learn indexes are this block, not cards.
- **Install tabs.** Tabs per platform, each panel a ruled list of command rows; the rest behind a
  disclosure. Equal height, so switching moves nothing.
- **Ink closing block.** The last cell of a page, often half of a two-cell row: an H2 and a line on
  ink with the inverted button pair. One per page.
- **Footer.** Three link groups and the 64px version bar, on every page.

Rhythm: cells at `cell-py`, nothing between cells but their rule; one idea per cell; at most one
solid button and one ink block per screen.

## Do's and Don'ts

- **Do** build every page from cells, the kit and the page sections above. A page class may place
  things; it never restyles a `ui-*` class.
- **Do** keep red for a broken rule and green for a pass. Nothing else on the site has a hue
  except syntax.
- **Do** show the real artifact first: a command you can copy, a file that runs, the checker's
  output, a stepped machine.
- **Do** render the served page and the mounted app as the same boxes.
- **Do** state limits in the main flow, in plain words.
- **Don't** round a corner, add a shadow, a gradient, a blur, a glow or an icon grid.
- **Don't** add a grey: text is ink, muted or faint; lines are rule or rule soft.
- **Don't** use weight for hierarchy beyond 500, or any size under 12px.
- **Don't** animate on hover, on scroll or on load; the only motion is a figure stepping when asked.
- **Don't** put a benchmark number, a date or a version anywhere but the benchmarks page, and never
  type a fact outside `src/facts.ts`.
- **Don't** truncate a command with an ellipsis or wrap code.
- **Don't** add cards, badges, testimonials, star counts, an announcement bar or emoji.

## Relation to the reference

This system holds itself to workerd.dev's craft, compiled in
`design/workerd.DESIGN.md`, and follows it where the craft is general: one ink at one rule
weight for frames, a panel for material things, radius 0 and no shadows, an 8px spacing scale
(the same eight steps), a 12-column grid that drops to 4 at 1024, two full-height frame rules,
section rules drawn without layout shift, instant hovers, code heights on the 8px grid, copy
buttons that announce, the one inverted closing block, and limits stated in the open.

It departs on purpose where the identity or the reader needs it:
- **The drawings** are stepped isometric machines driven by real checker traces, on panel plates
  with Label corners, not ambient looping schematics on a dot grid; nothing moves until asked.
- **The violation word**: the site's only accent means a broken rule (signal) or a pass, never
  brand or navigation; workerd's orange is brand and fills its nav wipe.
- **Command rows wrap** between arguments; workerd truncates with an ellipsis.
- **A real dark theme** on every page, with its own rule tone; workerd's home is light only.
- **Two line weights** (ink frame, soft detail) where workerd uses ink for every line.
- **Mono labels** (12px uppercase) and a 44px control height; workerd sets labels in its sans and
  controls at 48px.

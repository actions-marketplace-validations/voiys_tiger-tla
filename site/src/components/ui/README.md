# The site on Effect UI

How a page is written, served and hydrated, and what the kit gives you. The contract with the page
owners is `MIGRATION.md` (in the brief); this is the reference for the code. Effect UI is `effect/ui`
in `effect` 4.2.1, pinned exactly (`package.json` and `overrides`). Every module there is
`@stability experimental`; read "Upgrading effect" before you move the pin.

## A page

A page is `src/pages/<page>/page.ts`, exporting `Page`: an `Html.component` whose props are
`{ route: AppRoute }`. `src/components/shell/pages.ts` loads it with `Component.lazy`, and the App
(`src/App.ts`) draws it inside `main#page-host`.

```ts
// src/pages/downloads/page.ts, the reference
export const Page = Html.component({ name: "DownloadsPage", props: Schema.Struct({ route: AppRoute }), model: Schema.Null, message: Schema.Never }).make({
  init: () => null,
  update: ($) => $.model,
  head: () => [Head.title(DOWNLOADS.title)],
  view: (h) => downloadsContent(kitFor(h), { installTabs: InstallMethodTabs(h, { key: "install", props: { initialTab: NEUTRAL_INSTALL_TAB } }) }),
});
```

- **One instance per page.** The App keys a page by `pageOf(route)` (`src/routes.ts`). A route
  inside the page (chapter to chapter, `/playground` to `/p/:id`, one preset to another) is a props
  change: follow it with `onPropsChange`, and don't remount.
- **Not ported yet:** `export const Page = placeholderPage("<page>")`
  (`src/components/shell/Placeholder.ts`): the shell around the route's title and one line. It is the
  only temporary thing left, and it goes with the last port.
- **Routes** are `AppRoute` (`src/routes.ts`): parse, print and match, with a catch-all `NotFound`.
  BrowserRouter follows a click on any link the routes parse, so the catch-all would catch
  `/skill.md` too. The kit's `link()` adds `rel="external"` to a same-site file, and BrowserRouter
  leaves those to the browser.

## Served, then hydrated

1. The Worker (`src/server/seo.ts` `resolveRouteMeta`) renders the App at the route's canonical path
   (`src/server/render.ts` `renderAppHtml`). It uses the canonical path, never the raw request URL,
   so an unknown query never reaches the page or its state.
2. `HtmlServer.renderToHtml` does not throw when a view fails; it reports `failures`. `renderRootHtml`
   throws `RenderFailure` on any, so a broken page is a 500 with its error, never an empty 200
   (`test/render-failure.test.ts`).
3. The body is `<div id="app">…</div><script type="application/json" id="app-state">…</script>`.
   Hosts the view leaves empty (figures, toys, the state graph) are filled by the host registry
   (`src/server/hosts.ts`, one filler per tag in `src/hostTags.ts`).
4. `src/entry.ts` defines the host elements (a defined custom element keeps nodes the view doesn't
   declare), then runs `HtmlHydrate.hydrate(SiteApp, Router.props(AppRoute), #app, state, { head: false })`
   under `BrowserRouter.layer({ focus: false, announce: false })`. After a navigation the App moves
   focus to main and announces the title itself, as the site always did.
5. The Worker still writes the head; `head: false` keeps the App out of it until pages own their heads.

The App's `mounted` flag is false in the server's render and in the frame it hydrates, and true once
`ReadBrowser` has run. It switches the header between its served form (the scripting controls inert)
and its live form.

## The kit

`kitFor(h)` (`src/components/ui/kit.ts`) returns the site's kit with the same names as the tree kit
(`treeKit`, `src/ui/components.ts`): `heading`, `prose`, `code`, `commandRow`, `codeBlock`, `table`,
`link`, `button`, `details` and the rest (`src/ui/kit.ts` lists them). Write static content once,
generic over the kit, and both renderers draw it (`src/pages/downloads/content.ts`):

```ts
export const downloadsContent = <N extends C, C>(k: Kit<N, C>, slots: { readonly installTabs: Kid<C> }) => …
```

What the Effect UI renderer adds by itself:

- **`CopyButton`** for every `copyButton` (command rows, code blocks). It is a component that owns its
  tip; `WriteClipboard` is behind a service. It finds the text to select from its own node (an
  `Html.ref`), so two buttons with one label never select each other's text.
- **`TrackOverflow`** on every `[data-scroll-region]` and tab list: the edge fades, the region's tab
  stop while it scrolls, and keeping the selected tab in view.

Components beside it: `Tabs` (kit `Tabs` with the site's markup; every panel drawn, none inert, each a
tab stop, the kit's ids), `CopyButton`, `TrackOverflow`. `kit.test.ts` holds the two renderers'
markup equal.

## What never goes in a view

- Reading or writing the DOM, `document`, `window`, `localStorage`, timers, `fetch`. I/O is a
  `Command` (`Command.make`, or `Command.Service` when a test must replace it). An element's node is
  reached with an `Html.ref` from a Command (`Renderer.Refs`, or `HtmlCommand.focus(ref)`).
- State in the DOM. State lives in the Model, and the view is a function of it. A controlled
  `details` or `dialog` follows the Model, and its events come back as Messages.
- `innerHTML` or an HTML string. Effect UI has none, and the kit throws on `inner` and `on` in
  attributes. A region drawn by an imperative library (CodeMirror, the state graph, a figure) is a
  `Mount` on a host element. The Mount gets `changes` for new args, returns `Component.noop`, and
  gives everything back in its finalizer.

## Tests

- **Story tests** (`effect/ui/testing` `Story`) for every component with Commands: send Messages and
  expect the exact Commands. Every Command must be resolved, or kept pending on purpose, before the
  story ends (`CopyButton.test.ts`, `InstallMethodTabs.test.ts`).
- **`test/pages.test.ts`** compares every route with its golden page (`test/golden`, captured from the
  baseline Worker by `scripts/golden/capture.ts`). Head, header, footer and the page are compared as
  HTML. A hosted page must be equal; a ported one may differ only by the kit's attributes,
  the old action wiring, the kit's ids and the host elements, and every id its ARIA names must exist.
  A route on the placeholder is compared on its head, header and footer only.
- **`test/live-edge.test.ts`** (`V01_BASE_URL`) runs against a running Worker.

## Upgrading effect

The pin is exact because Effect UI may change in a minor release. Before moving it:

1. Read the `effect` changelog for every `effect/ui` entry between the pins (the repo's
   `.changeset` directory on `main` for what is coming). Known on `main` after 4.2.1:
   `MarkdownParser.parseMarkdown` returns a `Result` instead of throwing.
2. Bump `dependencies` and `overrides` together, then run the gates:
   `bun run typecheck && bun test && bun run build && bun run design:check`.
3. Run `test/pages.test.ts`, the Story tests and `test/live-edge.test.ts` against the harness. A
   golden that differs after an upgrade is a finding, not a recapture.

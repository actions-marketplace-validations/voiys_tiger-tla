# The site on Effect UI

How a page is written, served and hydrated, and what the kit gives you. Effect UI is `effect/ui` in
`effect` 4.2.1, pinned exactly (`package.json` and `overrides`). Every module there is
`@stability experimental`; read "Upgrading effect" before you move the pin. The framework's own guides
are in `node_modules/effect/ai-docs/src/90_ui/` (start at `index.md`).

## A page

A page is `src/pages/<page>/page.ts`, exporting `Page`: an `Html.component` whose props are `PageProps`
(`{ route, origin }`, src/routes.ts). `src/components/shell/pages.ts` loads it with `Component.lazy`, and
the App (`src/App.ts`) draws it inside `main#page-host`.

```ts
// src/pages/downloads/page.ts, the reference
export const Page = Html.component({ name: "DownloadsPage", props: PageProps, model: Schema.Null, message: Message }).make({
  init: () => null,
  update: { ClickedReload: ($) => $.run(ReloadPage.make()) },
  head: ($) => pageHead(downloadsHead($.props.origin)),
  view: (h) => downloadsContent(kitFor(h), { installTabs: InstallTabsPart(h, { key: "install", props, fallback }) }),
});
```

- **One instance per page.** The App keys a page by `pageOf(route)` (src/routes.ts). A route inside the
  page (chapter to chapter, `/playground` to `/p/:id`) is a props change: follow it with `onPropsChange`.
- **The head is the page's own.** `head` returns `pageHead(input)` (src/head/pageHead.ts), its input built
  in the page's `head.ts` from src/head/site.ts. The Worker serves the tags the App's render folds, and the
  browser keeps every tag in step on each navigation. A `#hash` never touches the head.
- **Routes** are `AppRoute` (src/routes.ts), with a catch-all `NotFound`. BrowserRouter follows a click on
  any link the routes parse, so the kit's `link()` adds `rel="external"` to a same-site file (`/skill.md`).
- **Every page is a failure boundary** (src/components/shell/failure.ts `failureFallback`): a page whose
  code did not load, or that died in its view or a Command, is a message with Reload inside the shell. A
  part that can fail alone is a `Component.lazy` drawn with the same fallback (`InstallTabsPart`).
- **Code that only a page uses stays out of the entry.** Nothing may import a page, `Search`, the Menu
  drawer, the docs content or the Markdown parser statically from the shell: `test/worker-graph.test.ts`
  names what the entry may reach, and `bun run build` fails when the entry passes its gzip budget
  (scripts/check-sizes.ts).

## Served, then hydrated

1. The Worker (src/server/seo.ts) decides the status and the path the App renders at (an unknown
   `?preset=` is `/playground`; a missing share is the App's 404 page, `notFound`), then renders the App
   (src/server/render.ts). A view that fails on the server is a 500 with its error, never an empty 200.
2. The body is `<div id="app">…</div><script type="application/json" id="app-state">…</script>`; the state
   carries the root's props (`includeProps`). Hosts the view leaves empty (figures, toys, the state graph)
   are filled by the host registry (src/server/hosts.ts, one filler per tag in src/hostTags.ts).
3. src/entry.ts defines the host elements, then hydrates with the server's props
   (`HtmlHydrate.decodeProps`) and `head: true`, under `BrowserRouter.layer({ focus: false })`.
4. A navigation to another page waits for that page's code (`LoadPage`, `Router.unsettled`), so
   BrowserRouter scrolls and announces the title over the drawn page; then the App moves focus
   (`FocusPage`, on `Router.settled`): to a `#hash` target, else to `main`, unless the path stayed and
   focus is still in the page.

## The kit

`kitFor(h)` (src/components/ui/kit.ts) returns the site's kit over `h`: `cell`, `heading`, `prose`,
`code`, `commandRow`, `codeBlock`, `table`, `link`, `details` and the rest, each drawing the classes
src/tokens.css defines, with its attributes checked (src/components/ui/attributes.ts). Interactive parts
are components of their own over `effect/ui/kit`: `Button`, `Tabs`, `Checkbox`, `Input`/`Select`
(Field.ts), `CopyButton`, `Dialog`, `Palette`, `Drawer`, `FigureHost`, `TrackOverflow`. DESIGN.md
"Components" says what each looks like and when to use it.

Form controls are the browser's own (`<input>`, `<select>`, `<textarea>`, the checkbox and the theme
toggle), not `effect/ui/kit`'s headless ones: every page has to work with scripting off, and a native
control does, served as it is. The kit has no `input`/`select` helpers for that reason; use Field.ts.

## What never goes in a view

- Reading or writing the DOM, `document`, `window`, storage, timers, `fetch`. I/O is a `Command`
  (`Command.make`, or `Command.Service` when a test must replace it); a stream from the outside world is a
  Subscription; a region drawn by an imperative library (CodeMirror, the state graph, a figure, a toy) is a
  `Mount` on a host element that gives everything back in its finalizer.
- State outside the Model, including module-level `let`s. The view is a function of the Model and props.
- `innerHTML` or an HTML string: Effect UI has none, and the kit refuses unknown attributes. The one
  trusted-HTML seam is the Worker's: its document shell (src/server/render.ts, seo.ts) and the host
  registry (src/server/hosts.ts), whose fillers serve the first frame of the regions the App leaves empty
  (figures' frame.ts, the learn trees, the toys' first frames). An imperative host writes its own inside
  from the same builders (figures' attach.ts, the state graph); nothing else builds an HTML string.
- A raw error message in front of a reader: `describeFailure` (src/ui/failure.ts) gives the words; the
  error itself goes to the console, or into a closed "Details for a bug report" disclosure. A message
  that names the site's own `src/` files is for the console only.

## Tests

- **Story** (`effect/ui/testing`) for `update` and its Commands: every Command resolved, or kept pending on
  purpose, before the story ends (src/App.story.test.ts, `InstallMethodTabs.test.ts`).
- **Scene** for a view, **Play** (`HtmlPlay` on `TestHost`) for what crosses a boundary: a child's real
  view, a Command's real body (src/components/shell/PartFailed.test.ts).
- **test/pages.test.ts** compares every route with its golden (test/golden, captured from this app by
  scripts/golden/capture.ts): head, header, page and footer as the Worker serves them. A change you meant
  is a re-capture of that route, said in the commit.
- **test/live-edge.test.ts** (`SITE_BASE_URL`) runs against a running Worker.

## Upgrading effect

The pin is exact because Effect UI may change in a minor release. Before moving it:

1. Read the `effect` changelog for every `effect/ui` entry between the pins.
2. Bump `dependencies` and `overrides` together, then run the gates:
   `bun run typecheck && bun test && bun run build && bun run design:check && bun run figures:check`.
3. A golden that differs after an upgrade is a finding, not a re-capture.

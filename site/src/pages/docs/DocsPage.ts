/**
 * /docs and /docs/:quadrant/:slug as one Effect UI page: one instance for every
 * docs route (`pageOf`), so the command builder keeps its state while the reader moves between articles.
 *
 * - Model: the section in view, the "Copy page as Markdown" status, the "All docs" drawer, and `live`
 *   (false in the served page and the frame it hydrates; the scroll spy's first report sets it).
 * - Commands: copy the page's Markdown, announce the result, clear it after 2 s.
 * - A mount on the article reports the section in view (a scroll listener reading the headings' boxes,
 *   which only the browser can do); a subscription closes the drawer when the window widens past 1024.
 * - The view is view.ts on the site's kit; the article's Markdown is markdown.ts (Effect UI's parser).
 */
import { Effect, Layer, Queue, Schema, Stream } from "effect";
import { Command, Component, Mount, UiSchema } from "effect/ui";
import { Html, HtmlSubscription } from "effect/ui/html";

import { NotFound } from "../../components/shell/Shell.ts";
import { kitFor, type Node } from "../../components/ui/kit.ts";
import { pageHead } from "../../head/pageHead.ts";
import { AppRoute, PageProps, toSiteRoute } from "../../routes.ts";
import { Announce } from "../../status/Announce.ts";
import { Clipboard } from "../../ui/Clipboard.ts";
import { DOCS_COPY } from "./copy.ts";
import { docsHead } from "./head.ts";
import { DOCS_IDS, articleAt, isCliReference, tocIds, tocOf } from "./outline.ts";
import { docTwin } from "./twin.ts";
import { docsArticleView, docsIndexView, type ArticleState } from "./view.ts";
import type { DocFigure } from "./articleFigures.ts";
import { FigureHost, type FigureEvent } from "../../components/ui/FigureHost.ts";
import { manifestOf } from "../../figures/parts.ts";
import { FigureSteps } from "../../figures/steps.ts";

/**
 * The command builder, drawn only on the CLI reference: its code (and its Field and Checkbox) loads with that page
 * alone. The server waits for it and hydration keeps its nodes while the module loads (`Component.lazy`).
 */
const CommandBuilder = Component.lazy("CommandBuilder", () => import("./CommandBuilder.ts").then((module) => module.CommandBuilder));

/** How long "Copied." stays beside the page actions. */
export const COPY_STATUS_MS = 2000;
/** A section is current once its heading's top has passed this fraction of the viewport, from the top (QA: 96 px was late). */
export const SPY_LINE = 1 / 3;

const FigureVariantSchema = Schema.Literals(["default", "fixed"]);

/** The figure an article places (at most one per article): where it stands, as the figure reports it. */
const FigureState = Schema.Struct({
  /** The step it shows (0-based), or null before it has said (it starts on its run's last step). */
  step: Schema.NullOr(Schema.Number),
  variant: FigureVariantSchema,
  /** The drawing is in and the figure works: the step list's buttons work. */
  ready: Schema.Boolean,
  /** Below 768 the step list folds; the reader opened it. */
  stepsOpen: Schema.Boolean,
});

export const DocsModel = Schema.Struct({
  live: Schema.Boolean,
  activeSection: Schema.NullOr(Schema.String),
  copyStatus: Schema.String,
  copySeq: Schema.Number,
  drawerOpen: Schema.Boolean,
  figure: FigureState,
});
export type DocsModel = typeof DocsModel.Type;

export const DocsMessage = UiSchema.TaggedEnum({
  /** The scroll spy's report: the article is live, and this section (or none yet) is in view. */
  ReportedSection: { id: Schema.NullOr(Schema.String) },
  ClickedCopyPage: {},
  CompletedCopyPage: { ok: Schema.Boolean },
  ElapsedCopyStatus: { seq: Schema.Number },
  ClickedAllDocs: {},
  ClosedDrawer: {},
  WidenedPastDrawer: {},
  ChangedRoute: {},
  /** The figure reported where it stands (FigureHost's Ready, Stepped and ChangedVariant). */
  MovedFigure: { step: Schema.Number, variant: Schema.NullOr(FigureVariantSchema), ready: Schema.Boolean },
  PickedFigureStep: { step: Schema.Number },
  ToggledFigureSteps: {},
});
export type DocsMessage = typeof DocsMessage.Type;

/**
 * Writes the page's Markdown to the clipboard (the `Clipboard` service). A refusal is a result the reader
 * sees ("Not copied. Open View Markdown…": the page text is not on screen to select), and it is logged.
 */
export class CopyPageMarkdown extends Command.Service<CopyPageMarkdown>()("tiger/docs/CopyPageMarkdown", {
  args: { text: Schema.String },
  success: DocsMessage,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const clipboard = yield* Clipboard;
      return ({ text }: { readonly text: string }) =>
        clipboard.writeText(text).pipe(
          Effect.as(DocsMessage.CompletedCopyPage({ ok: true })),
          Effect.catchTag("ClipboardUnavailable", ({ reason }) =>
            Effect.sync(() => {
              console.error(`[tiger-tla] docs: Copy page as Markdown failed: ${reason}`);
              return DocsMessage.CompletedCopyPage({ ok: false });
            }),
          ),
        );
    }),
  );
}

export const ElapseCopyStatus = Command.make("ElapseCopyStatus", { args: { seq: Schema.Number } }, ({ seq }) =>
  Effect.sleep(COPY_STATUS_MS).pipe(Effect.as(DocsMessage.ElapsedCopyStatus({ seq }))),
);

/**
 * The current "On this page" entry: the last heading whose top has passed the top third of the viewport (the first
 * before any has; the last once the page is scrolled to its end, where a short last section never gets that high).
 */
export const currentSection = (headings: ReadonlyArray<{ readonly id: string; readonly top: number }>, viewportHeight: number, atEnd: boolean): string | null => {
  const first = headings[0];
  if (first === undefined) return null;
  if (atEnd) return headings[headings.length - 1]?.id ?? null;
  let active = first.id;
  for (const heading of headings) {
    if (heading.top > viewportHeight * SPY_LINE) break;
    active = heading.id;
  }
  return active;
};

const sectionInView = (doc: Document, ids: ReadonlyArray<string>): string | null => {
  const headings = ids.flatMap((id) => {
    const node = doc.getElementById(id);
    return node === null ? [] : [{ id, top: node.getBoundingClientRect().top }];
  });
  const view = doc.defaultView;
  const scroller = doc.scrollingElement ?? doc.documentElement;
  const height = view?.innerHeight ?? 0;
  return currentSection(headings, height, scroller.scrollTop > 0 && scroller.scrollTop + height >= scroller.scrollHeight - 2);
};

/**
 * The scroll spy: reports the section in view now (which also says the page is live), then each time
 * scrolling moves it. `ids` are the "On this page" targets; a new article sends new ones through `changes`.
 */
export const WatchSections = Mount.makeStream(
  "WatchDocsSections",
  { args: { ids: Schema.Array(Schema.String) } },
  (node: HTMLElement, { ids }, changes) =>
    Stream.callback<string | null>(
      Effect.fnUntraced(function* (queue) {
        const doc = node.ownerDocument;
        const view = doc.defaultView;
        if (view === null) return yield* Effect.die(new Error("[tiger-tla] docs: the article is in a document without a window"));
        let current = ids;
        let last: string | null | undefined = undefined;
        const report = (): void => {
          const id = sectionInView(doc, current);
          if (id === last) return;
          last = id;
          Queue.offerUnsafe(queue, id);
        };
        yield* Effect.acquireRelease(
          Effect.sync(() => view.addEventListener("scroll", report, { passive: true })),
          () => Effect.sync(() => view.removeEventListener("scroll", report)),
        );
        report();
        yield* Stream.runForEach(changes, (next) =>
          Effect.sync(() => {
            current = next.ids;
            last = undefined;
            report();
          }),
        ).pipe(Effect.forkScoped);
      }),
    ),
);

const initialFigure = (): DocsModel["figure"] => ({ step: null, variant: "default", ready: false, stepsOpen: false });

/** A figure's events as the page's messages: where it stands. A landing or a failure (the figure says it in its stage) sends nothing. */
const onFigure = (event: FigureEvent): DocsMessage | Component.Noop => {
  switch (event._tag) {
    case "Ready":
      return DocsMessage.MovedFigure({ step: event.step, variant: event.variant, ready: true });
    case "Stepped":
      return DocsMessage.MovedFigure({ step: event.step, variant: null, ready: true });
    case "ChangedVariant":
      return DocsMessage.MovedFigure({ step: event.step, variant: event.variant, ready: true });
    case "Landed":
    case "Failed":
      return Component.noop;
  }
};

/** The step the figure shows, or its run's last before it has said (where it starts). */
const figureStepOf = (figure: DocFigure, state: DocsModel["figure"]): number => {
  if (state.step !== null) return state.step;
  const steps = state.variant === "fixed" ? manifestOf(figure.figure).steps.fixed : manifestOf(figure.figure).steps.default;
  if (steps === undefined || steps.length === 0) throw new Error(`[docs] ${figure.figure} has no ${state.variant} steps`);
  return steps.length - 1;
};

const initialModel = (): DocsModel => ({ live: false, activeSection: null, copyStatus: "", copySeq: 0, drawerOpen: false, figure: initialFigure() });

export const DocsPage = Html.component({
    name: "DocsPage",
    props: PageProps,
    model: DocsModel,
    message: DocsMessage,
  })
    .make({
      init: () => initialModel(),
      update: {
        ReportedSection: ($, { id }) => $.evolve({ live: true, activeSection: id }),
        ClickedCopyPage: ($) => {
          const route = $.props.route;
          const article = route._tag === "DocsArticle" ? articleAt(route.params.quadrant, route.params.slug) : undefined;
          if (article === undefined) throw new Error("[tiger-tla] docs: Copy page as Markdown outside an article");
          // The page's Markdown twin, the string /docs/<quadrant>/<slug>.md serves (twin.ts).
          return $.run(CopyPageMarkdown.make({ text: docTwin($.props.origin, article) }));
        },
        CompletedCopyPage: ($, { ok }) => {
          const seq = $.model.copySeq + 1;
          const text = ok ? DOCS_COPY.actions.copied : DOCS_COPY.actions.notCopied;
          return $.evolve({ copyStatus: text, copySeq: seq })
            .run(Announce.make({ text }).pipe(Command.asNoop))
            .run(ElapseCopyStatus.make({ seq }));
        },
        ElapsedCopyStatus: ($, { seq }) => (seq === $.model.copySeq ? $.evolve({ copyStatus: "" }) : $.model),
        ClickedAllDocs: ($) => $.evolve({ drawerOpen: true }),
        ClosedDrawer: ($) => $.evolve({ drawerOpen: false }),
        WidenedPastDrawer: ($) => $.evolve({ drawerOpen: false }),
        ChangedRoute: ($) => $.evolve({ activeSection: null, copyStatus: "", drawerOpen: false, figure: initialFigure() }),
        MovedFigure: ($, { step, variant, ready }) => $.evolve({ figure: { ...$.model.figure, step, ready, variant: variant ?? $.model.figure.variant } }),
        PickedFigureStep: ($, { step }) => $.evolve({ figure: { ...$.model.figure, step } }),
        ToggledFigureSteps: ($) => $.evolve({ figure: { ...$.model.figure, stepsOpen: !$.model.figure.stepsOpen } }),
      },
      onPropsChange: (props, previous) => (AppRoute.print(props.route) === AppRoute.print(previous.route) ? undefined : DocsMessage.ChangedRoute()),
      subscriptions: ($) => [$.model.drawerOpen && HtmlSubscription.onMediaQuery("(min-width: 1024px)", (wide) => (wide ? DocsMessage.WidenedPastDrawer() : undefined))],
      head: ($) => {
        const route = toSiteRoute($.props.route);
        if (route._tag !== "DocsIndex" && route._tag !== "DocsArticle") throw new Error(`[docs] the docs page got the route ${route._tag}`);
        return pageHead(docsHead(route, $.props.origin));
      },
      view: (h, model) => {
        const k = kitFor(h);
        const route = h.props.route;
        if (route._tag === "DocsIndex") return docsIndexView(k);
        if (route._tag !== "DocsArticle") throw new Error(`[docs] the docs page got the route ${route._tag}`);
        const article = articleAt(route.params.quadrant, route.params.slug);
        if (article === undefined) return NotFound(k, AppRoute.print(route));
        const state: ArticleState<DocsMessage> = {
          activeSection: model.activeSection,
          copyStatus: model.copyStatus,
          drawerOpen: model.drawerOpen,
          live: model.live,
          onCopyPage: DocsMessage.ClickedCopyPage(),
          onAllDocs: DocsMessage.ClickedAllDocs(),
          onCloseDrawer: DocsMessage.ClosedDrawer(),
          builder: isCliReference(article) ? CommandBuilder(h, { key: "cli-builder", props: { live: model.live } }) : null,
          // Served posed, the drawing in the page (readers without scripting see it too).
          figure: (figure) =>
            FigureHost(
              h,
              { id: figure.figure, fig: figure.fig, load: "eager", terms: "state", variant: model.figure.variant, ...(model.figure.step === null ? {} : { step: model.figure.step }) },
              onFigure,
            ).key(`figure-${figure.figure}`) as unknown as Node<DocsMessage>,
          figureSteps: (figure) =>
            FigureSteps(h, {
              id: figure.figure,
              step: figureStepOf(figure, model.figure),
              variant: model.figure.variant,
              open: model.figure.stepsOpen,
              ready: model.figure.ready,
              onPick: (step) => DocsMessage.PickedFigureStep({ step }),
              onToggle: DocsMessage.ToggledFigureSteps(),
              terms: "state",
            }),
          article: (children) =>
            // The mount needs the runtime's own services (FrameworkService), which no component lists as a
            // requirement (Component.make excludes them): the kit erases them the same way for its mounts.
            h.article
              .attrs({ class: "docs-article", "aria-labelledby": DOCS_IDS.title })
              .onMount(WatchSections({ ids: tocIds(tocOf(article)) }).pipe(Mount.map((id) => DocsMessage.ReportedSection({ id }))))
              .children(...children) as unknown as Node<DocsMessage>,
        };
        return docsArticleView(h, k, article, state);
      },
    })
    .pipe(Component.provide(Layer.mergeAll(Announce.layer, CopyPageMarkdown.layer.pipe(Layer.provide(Clipboard.layer)))));

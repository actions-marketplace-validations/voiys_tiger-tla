/**
 * /docs and /docs/:quadrant/:slug, plus the global ⌘K palette (search.ts).
 *
 * Exports (consumed by src/router.ts):
 *   - `docsPage: PageView` (id "docs"). One embedded Foldkit runtime per mount; route changes
 *     inside /docs arrive through `updateRoute` over an inbound Port, so the builder state and
 *     the open drawer survive them.
 *   - `openGlobalSearch` (search.ts).
 *
 * The markup is the DOM-free trees in tree.ts and builderTree.ts (the Worker renders the same
 * trees with `toHtml`), drawn here with `toFoldkit`. This file adds only what needs a browser:
 * the drawer below 1024 (a dialog: focus moves in, Escape closes, focus returns), "Copy page as
 * Markdown", the builder's state, and "On this page" following the section in view.
 */
import "./docs.css";

import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import { Command, Dom, Mount, Port, Runtime, Subscription, type Update } from "foldkit";
import type { Html, HtmlBuilder } from "foldkit/html";
import { defineMessageUnion } from "foldkit/message";
import { modifyFields } from "foldkit/struct";

import { SITE_TITLES, setPageTitle, type PageView, type SiteRoute } from "../../contracts.ts";
import { findDoc, type DocArticle } from "../../content/docs/index.ts";
import { mountFigureHost } from "../../figures/host.ts";
import { notFoundTree } from "../../layout.ts";
import { button, label } from "../../ui/components.ts";
import { announce } from "../../ui/behaviors.ts";
import { toFoldkit, type FoldkitHandlers } from "../../ui/foldkit.ts";
import { el, type UiElement } from "../../ui/tree.ts";
import { BUILDER_ACTIONS, OPTION_GROUP_ORDER, builderTree, groupOfOption, isGroupOpen, type OptionGroup } from "./builderTree.ts";
import {
  CHECK_MODES,
  INITIAL_BUILDER,
  SUBCOMMANDS,
  setOptionValue,
  toggleOption,
  type BuilderState,
  type CheckMode,
  type Subcommand,
} from "./cliBuilder.ts";
import { DOCS_COPY } from "./copy.ts";
import { DOCS_ACTIONS, DOCS_IDS, docsArticleTree, docsIndexTree, docsNavList, docsPageMarkdown, docsTitle, isCliReference, tocIds, tocOf } from "./tree.ts";

export { openGlobalSearch } from "./search.ts";

const COPY_STATUS_MS = 2000;
/** A heading counts as "in view" once its top is this close to the top of the viewport. */
const SPY_OFFSET_PX = 96;

const SUBCOMMAND_IDS = SUBCOMMANDS.map((entry) => entry.id) as ReadonlyArray<Subcommand>;
const CHECK_MODE_IDS = CHECK_MODES.map((entry) => entry.id) as ReadonlyArray<CheckMode>;

// ============================================================================
// Model
// ============================================================================

const DocRouteSchema = Schema.Struct({
  quadrant: Schema.NullOr(Schema.String),
  slug: Schema.NullOr(Schema.String),
});
type DocRoute = typeof DocRouteSchema.Type;

const BuilderSchema = Schema.Struct({
  sub: Schema.Literals(["check", "pcal", "conform", "lsp"]),
  mode: Schema.Literals(["bfs", "simulate", "symbolic", "prove", "trace"]),
  spec: Schema.String,
  trace: Schema.String,
  simParams: Schema.String,
  on: Schema.Array(Schema.String),
  values: Schema.Record(Schema.String, Schema.String),
});

const Model = Schema.Struct({
  quadrant: Schema.NullOr(Schema.String),
  slug: Schema.NullOr(Schema.String),
  isDrawerOpen: Schema.Boolean,
  activeSection: Schema.NullOr(Schema.String),
  copyStatus: Schema.String,
  copySeq: Schema.Number,
  builder: BuilderSchema,
  /**
   * The reader's choice for each of the builder's option groups on a phone (opened or closed its
   * fold, or worked in it). docs.css folds them below 768px; the markup is the same at every width.
   */
  groupOpen: Schema.Record(Schema.String, Schema.Boolean),
  /** The builder's exit-code table on a phone: folded until the reader opens it. */
  isExitCodesOpen: Schema.Boolean,
});
type Model = typeof Model.Type;

const docRouteOf = (route: SiteRoute): DocRoute =>
  route._tag === "DocsArticle" ? { quadrant: route.quadrant, slug: route.slug } : { quadrant: null, slug: null };

const articleFor = (route: DocRoute): DocArticle | undefined =>
  route.quadrant !== null && route.slug !== null ? findDoc(route.quadrant, route.slug) : undefined;

const pathOf = (route: DocRoute): string => (route.slug === null ? "/docs" : `/docs/${route.quadrant ?? ""}/${route.slug}`);

/** Same string the Edge puts in <title> for this URL. Unknown articles are a 404 at the Edge too. */
const titleFor = (route: DocRoute): string => {
  if (route.slug === null) return docsTitle(null);
  const article = articleFor(route);
  return article === undefined ? SITE_TITLES.notFound : docsTitle(article);
};

const firstSection = (route: DocRoute): string | null => {
  const article = articleFor(route);
  return article === undefined ? null : (tocIds(tocOf(article))[0] ?? null);
};

const toModelBuilder = (state: BuilderState): Model["builder"] => ({
  sub: state.sub,
  mode: state.mode,
  spec: state.spec,
  trace: state.trace,
  simParams: state.simParams,
  on: [...state.on],
  values: { ...state.values },
});

// ============================================================================
// Messages
// ============================================================================

const Message = defineMessageUnion({
  ChangedRoute: { route: DocRouteSchema },
  CompletedSetTitle: {},
  ClickedCopyPage: {},
  CompletedCopyPage: { ok: Schema.Boolean },
  ExpiredCopyStatus: { seq: Schema.Number },
  ClickedOpenDrawer: {},
  ClickedCloseDrawer: {},
  CancelledDrawer: {},
  WidenedPastDrawer: {},
  CompletedSyncDrawer: {},
  ScrolledToSection: { id: Schema.String },
  SelectedSubcommand: { sub: Schema.Literals(["check", "pcal", "conform", "lsp"]) },
  SelectedMode: { mode: Schema.Literals(["bfs", "simulate", "symbolic", "prove", "trace"]) },
  ToggledOption: { key: Schema.String },
  ChangedOptionValue: { key: Schema.String, value: Schema.String },
  ChangedSpec: { value: Schema.String },
  ChangedTrace: { value: Schema.String },
  ChangedSimParams: { value: Schema.String },
  ClickedResetBuilder: {},
  ToggledGroup: { group: Schema.String },
  ToggledExitCodes: {},
  MountedFigure: {},
});
type Message = typeof Message.Type;

// ============================================================================
// Commands
// ============================================================================

const SetTitle = Command.define("SetTitle", {
  args: { title: Schema.String },
  messages: [Message.CompletedSetTitle],
  execute: ({ title }) =>
    Effect.sync(() => {
      setPageTitle(title);
      return Message.CompletedSetTitle();
    }),
});

/** Writes the page's Markdown to the clipboard and says the result through the shell's status region. */
const CopyPage = Command.define("CopyPage", {
  args: { text: Schema.String },
  messages: [Message.CompletedCopyPage],
  execute: ({ text }) =>
    Effect.tryPromise({
      try: async () => {
        const clipboard = navigator.clipboard as Clipboard | undefined;
        if (clipboard === undefined || typeof clipboard.writeText !== "function") {
          throw new Error("navigator.clipboard is unavailable (insecure context or old browser)");
        }
        await clipboard.writeText(text);
      },
      catch: (error) => error,
    }).pipe(
      Effect.match({
        onSuccess: () => {
          announce(DOCS_COPY.actions.copied);
          return Message.CompletedCopyPage({ ok: true });
        },
        onFailure: (error) => {
          console.error("[tiger-tla] docs: Copy page as Markdown failed:", error);
          announce(DOCS_COPY.actions.notCopied);
          return Message.CompletedCopyPage({ ok: false });
        },
      }),
    ),
});

const ExpireCopyStatus = Command.define("ExpireCopyStatus", {
  args: { seq: Schema.Number },
  messages: [Message.ExpiredCopyStatus],
  execute: ({ seq }) => Effect.sleep(COPY_STATUS_MS).pipe(Effect.as(Message.ExpiredCopyStatus({ seq }))),
});

/**
 * Opens or closes the drawer to match the Model. Open: focus goes to the page you are on in the
 * list. Close: focus returns to "Docs menu", or to <main> when a link in the drawer navigated.
 */
const SyncDrawer = Command.define("SyncDrawer", {
  args: { isOpen: Schema.Boolean, focusMain: Schema.Boolean },
  messages: [Message.CompletedSyncDrawer],
  execute: ({ isOpen, focusMain }) => {
    const selector = `#${DOCS_IDS.drawer}`;
    if (!isOpen) {
      return Dom.closeDialog(selector).pipe(
        Effect.tap(() =>
          Effect.sync(() => {
            if (!focusMain) return;
            const main = document.getElementById("page-host");
            if (main === null) throw new Error("[tiger-tla] docs: no main#page-host to return focus to");
            main.focus({ preventScroll: true });
          }),
        ),
        Effect.orDie,
        Effect.as(Message.CompletedSyncDrawer()),
      );
    }
    return Effect.suspend(() => {
      const current = `${selector} .docs-nav-link[aria-current="page"]`;
      const focusSelector = document.querySelector(current) !== null ? current : `${selector} .docs-nav-link`;
      return Dom.showDialog(selector, { isModal: true, focusSelector });
    }).pipe(Effect.orDie, Effect.as(Message.CompletedSyncDrawer()));
  },
});

// ============================================================================
// Update
// ============================================================================

type UpdateReturn = Update.Return<Model, Message>;

const withBuilder = (model: Model, next: BuilderState): UpdateReturn => ({ model: modifyFields(model, { builder: () => toModelBuilder(next) }) });

/** The group of an option the reader just worked in stays open from now on (phones fold the others). */
const rememberGroup = (model: Model, key: string): Model => {
  const group = groupOfOption(key);
  if (group === null) throw new Error(`[tiger-tla] docs: builder option "${key}" has no group`);
  return model.groupOpen[group] === true ? model : modifyFields(model, { groupOpen: (open) => ({ ...open, [group]: true }) });
};

const toggleGroup = (model: Model, group: OptionGroup): Model =>
  modifyFields(model, { groupOpen: (open) => ({ ...open, [group]: !isGroupOpen(model.builder, group, open) }) });

const setDrawer = (model: Model, isOpen: boolean, focusMain: boolean): UpdateReturn =>
  model.isDrawerOpen === isOpen
    ? { model }
    : { model: modifyFields(model, { isDrawerOpen: () => isOpen }), commands: [SyncDrawer({ isOpen, focusMain })] };

const update = (model: Model, message: Message): UpdateReturn =>
  Message.match<UpdateReturn>(message, {
    ChangedRoute: ({ route }) => {
      const closed = setDrawer(model, false, true);
      return {
        model: modifyFields(closed.model, {
          quadrant: () => route.quadrant,
          slug: () => route.slug,
          activeSection: () => firstSection(route),
          copyStatus: () => "",
        }),
        commands: [...(closed.commands ?? []), SetTitle({ title: titleFor(route) })],
      };
    },
    CompletedSetTitle: () => ({ model }),
    ClickedCopyPage: () => {
      const article = articleFor(model);
      if (article === undefined) throw new Error("[tiger-tla] docs: Copy page as Markdown outside an article");
      return { model, commands: [CopyPage({ text: docsPageMarkdown(article) })] };
    },
    CompletedCopyPage: ({ ok }) => {
      const seq = model.copySeq + 1;
      return {
        model: modifyFields(model, { copyStatus: () => (ok ? DOCS_COPY.actions.copied : DOCS_COPY.actions.notCopied), copySeq: () => seq }),
        commands: [ExpireCopyStatus({ seq })],
      };
    },
    ExpiredCopyStatus: ({ seq }) => ({ model: seq === model.copySeq ? modifyFields(model, { copyStatus: () => "" }) : model }),
    ClickedOpenDrawer: () => setDrawer(model, true, false),
    ClickedCloseDrawer: () => setDrawer(model, false, false),
    CancelledDrawer: () => setDrawer(model, false, false),
    WidenedPastDrawer: () => setDrawer(model, false, false),
    CompletedSyncDrawer: () => ({ model }),
    ScrolledToSection: ({ id }) => ({ model: id === model.activeSection ? model : modifyFields(model, { activeSection: () => id }) }),
    SelectedSubcommand: ({ sub }) => withBuilder(model, { ...model.builder, sub }),
    SelectedMode: ({ mode }) => withBuilder(model, { ...model.builder, mode }),
    ToggledOption: ({ key }) => withBuilder(rememberGroup(model, key), toggleOption(model.builder, key)),
    ChangedOptionValue: ({ key, value }) => withBuilder(rememberGroup(model, key), setOptionValue(model.builder, key, value)),
    ChangedSpec: ({ value }) => withBuilder(model, { ...model.builder, spec: value }),
    ChangedTrace: ({ value }) => withBuilder(model, { ...model.builder, trace: value }),
    ChangedSimParams: ({ value }) => withBuilder(model, { ...model.builder, simParams: value }),
    ClickedResetBuilder: () => withBuilder(modifyFields(model, { groupOpen: () => ({}) }), INITIAL_BUILDER),
    ToggledGroup: ({ group }) => {
      const known = OPTION_GROUP_ORDER.find((entry) => entry === group);
      if (known === undefined) throw new Error(`[tiger-tla] docs: unknown builder option group "${group}"`);
      return { model: toggleGroup(model, known) };
    },
    ToggledExitCodes: () => ({ model: modifyFields(model, { isExitCodesOpen: (open) => !open }) }),
    MountedFigure: () => ({ model }),
  });

// ============================================================================
// Subscriptions + ports
// ============================================================================

const ports = { inbound: { route: Port.inbound(DocRouteSchema) }, outbound: {} };

/** The "On this page" entry for the heading nearest above the top of the viewport (the first one before any). */
const sectionInView = (): string | null => {
  const ids = [...document.querySelectorAll<HTMLAnchorElement>(".docs-toc .docs-toc-link")].map((anchor) => decodeURIComponent(anchor.hash.slice(1)));
  const headings = ids.map((id) => document.getElementById(id)).filter((node): node is HTMLElement => node !== null);
  const first = headings[0];
  if (first === undefined) return null;
  const scroller = document.scrollingElement ?? document.documentElement;
  if (scroller.scrollTop > 0 && scroller.scrollTop + window.innerHeight >= scroller.scrollHeight - 2) return headings[headings.length - 1]?.id ?? null;
  let active = first.id;
  for (const node of headings) {
    if (node.getBoundingClientRect().top > SPY_OFFSET_PX) break;
    active = node.id;
  }
  return active;
};

const subscriptions = Subscription.make<Model, Message>()((entry) => ({
  route: Port.subscriptionEntry(ports.inbound.route, (route) => Message.ChangedRoute({ route })),
  drawerBreakpoint: Subscription.persistentEntry(
    Dom.streamFromMediaQuery({
      query: "(min-width: 1024px)",
      mapMatches: (isWide) => (isWide ? Message.WidenedPastDrawer() : Message.CompletedSyncDrawer()),
    }),
  ),
  scrollSpy: entry(
    { isArticle: Schema.Boolean },
    {
      modelToDependencies: (model) => ({ isArticle: model.slug !== null }),
      dependenciesToStream: ({ isArticle }) => {
        if (!isArticle) return Stream.empty;
        let last: string | null = null;
        return Dom.streamFromEventFilterMap({
          target: () => window,
          type: "scroll",
          options: { passive: true },
          filterMapEvent: () => {
            const id = sectionInView();
            if (id === null || id === last) return Option.none();
            last = id;
            return Option.some(Message.ScrolledToSection({ id }));
          },
        });
      },
    },
  ),
}));

// ============================================================================
// View
// ============================================================================

type H = HtmlBuilder<Message>;

/** Actions declared by the trees -> Messages. Anything unknown is a wiring bug. */
const onAction = (name: string, arg: string): Message => {
  switch (name) {
    case DOCS_ACTIONS.copyPage:
      return Message.ClickedCopyPage();
    case DOCS_ACTIONS.openMenu:
      return Message.ClickedOpenDrawer();
    case DOCS_ACTIONS.closeMenu:
      return Message.ClickedCloseDrawer();
    case BUILDER_ACTIONS.sub: {
      const sub = SUBCOMMAND_IDS.find((id) => id === arg);
      if (sub === undefined) throw new Error(`[tiger-tla] docs: unknown subcommand "${arg}"`);
      return Message.SelectedSubcommand({ sub });
    }
    case BUILDER_ACTIONS.mode: {
      const mode = CHECK_MODE_IDS.find((id) => id === arg);
      if (mode === undefined) throw new Error(`[tiger-tla] docs: unknown run mode "${arg}"`);
      return Message.SelectedMode({ mode });
    }
    case BUILDER_ACTIONS.toggle:
      return Message.ToggledOption({ key: arg });
    case BUILDER_ACTIONS.spec:
      return Message.ChangedSpec({ value: arg });
    case BUILDER_ACTIONS.trace:
      return Message.ChangedTrace({ value: arg });
    case BUILDER_ACTIONS.sim:
      return Message.ChangedSimParams({ value: arg });
    case BUILDER_ACTIONS.reset:
      return Message.ClickedResetBuilder();
    case BUILDER_ACTIONS.group:
      return Message.ToggledGroup({ group: arg });
    case BUILDER_ACTIONS.exits:
      return Message.ToggledExitCodes();
    default:
      if (name.startsWith(BUILDER_ACTIONS.value)) return Message.ChangedOptionValue({ key: name.slice(BUILDER_ACTIONS.value.length), value: arg });
      throw new Error(`[tiger-tla] docs: unknown action "${name}"`);
  }
};

/**
 * A figure host (figureHostTree, keyed) mounts its stepper when it comes near the viewport and is
 * destroyed with its element; the drawing is its own chunk, loaded then (src/figures/host.ts).
 */
const MountFigure = Mount.define("MountFigure", {
  messages: [Message.MountedFigure],
  execute: ({ element }) =>
    Effect.acquireRelease(
      Effect.sync(() => {
        if (!(element instanceof HTMLElement)) throw new Error("[tiger-tla] docs: a figure host must be an HTMLElement");
        return mountFigureHost(element);
      }),
      (handle) => Effect.sync(() => handle.destroy()),
    ).pipe(Effect.as(Message.MountedFigure())),
});

const handlersFor = (h: H): FoldkitHandlers<Message> => ({
  action: onAction,
  mount: (name) => {
    if (!name.startsWith("figure:")) throw new Error(`[tiger-tla] docs: no mount handler for data-mount="${name}"`);
    return h.OnMount(MountFigure());
  },
});

/** The drawer's content: a head with the close button, then the same list as the sidebar. */
const drawerTree = (article: DocArticle): UiElement =>
  el("div", { class: "site-drawer-frame" }, [
    el("div", { class: "site-drawer-head" }, [
      label([DOCS_COPY.nav.menu], { as: "p" }),
      button({ label: DOCS_COPY.nav.closeMenu, variant: "line", on: [DOCS_ACTIONS.closeMenu, ""] }),
    ]),
    el("nav", { class: "docs-drawer-nav", "aria-label": DOCS_COPY.nav.docs }, [docsNavList(article, DOCS_IDS.drawerNav)]),
  ]);

const viewArticle = (h: H, model: Model, article: DocArticle): ReadonlyArray<Html | string> => [
  toFoldkit(
    h,
    docsArticleTree(article, {
      builder: isCliReference(article) ? builderTree(model.builder, { groupOpen: model.groupOpen, exitCodesOpen: model.isExitCodesOpen }) : null,
      activeSection: model.activeSection,
      copyStatus: model.copyStatus,
      drawerOpen: model.isDrawerOpen,
    }),
    handlersFor(h),
  ),
  // Below 1024 the sidebar lives here: a dialog Dom.showDialog opens (focus in, the page behind inert).
  h.keyed("dialog")(
    DOCS_IDS.drawer,
    [h.Id(DOCS_IDS.drawer), h.Class("site-drawer docs-drawer"), h.AriaLabel(DOCS_COPY.nav.menu), h.OnCancel(Message.CancelledDrawer())],
    [toFoldkit(h, drawerTree(article), handlersFor(h))],
  ),
];

const view = (model: Model, h: H): Html => {
  const route = { quadrant: model.quadrant, slug: model.slug };
  const article = articleFor(route);
  return h.div(
    [h.Class("docs-root")],
    model.slug === null
      ? [toFoldkit(h, docsIndexTree(), handlersFor(h))]
      : article === undefined
        ? [toFoldkit(h, notFoundTree(pathOf(route)), handlersFor(h))]
        : viewArticle(h, model, article),
  );
};

// ============================================================================
// Hash anchors after an async render
// ============================================================================

const HASH_SCROLL_MAX_FRAMES = 30;

/**
 * The router settles a navigation synchronously, before this view has patched the new article
 * in, so a `#section` target does not exist yet. Try again on the next frames until the target
 * is inside the docs page (at least 2 frames, so a node of the previous article is not used).
 */
const scrollToHashWhenRendered = (): (() => void) => {
  const raw = window.location.hash.slice(1);
  if (raw === "") return () => undefined;
  let id = raw;
  try {
    id = decodeURIComponent(raw);
  } catch (error) {
    console.warn(`[tiger-tla] docs: the URL fragment "${raw}" is not valid percent-encoding; looking it up as written`, error);
  }
  let frame = 0;
  let handle = 0;
  const tick = (): void => {
    frame += 1;
    const target = frame >= 2 ? document.getElementById(id) : null;
    if (target !== null && target.closest(".docs-root") !== null) {
      target.scrollIntoView({ block: "start" });
      return;
    }
    if (frame < HASH_SCROLL_MAX_FRAMES) handle = requestAnimationFrame(tick);
  };
  handle = requestAnimationFrame(tick);
  return () => cancelAnimationFrame(handle);
};

// ============================================================================
// PageView
// ============================================================================

const initialModel = (route: DocRoute): Model => ({
  quadrant: route.quadrant,
  slug: route.slug,
  isDrawerOpen: false,
  activeSection: firstSection(route),
  copyStatus: "",
  copySeq: 0,
  builder: toModelBuilder(INITIAL_BUILDER),
  groupOpen: {},
  isExitCodesOpen: false,
});

export const docsPage: PageView = {
  id: "docs",
  mount: (container, ctx) => {
    const handle = Runtime.embed(
      Runtime.makeElement({
        Model,
        init: () => {
          const route = docRouteOf(ctx.route);
          return { model: initialModel(route), commands: [SetTitle({ title: titleFor(route) })] };
        },
        update,
        view,
        subscriptions,
        ports,
        container,
      }),
    );
    let cancelHashScroll = scrollToHashWhenRendered();
    return {
      updateRoute: (route) => {
        handle.ports.route.send(docRouteOf(route));
        cancelHashScroll();
        cancelHashScroll = scrollToHashWhenRendered();
      },
      dispose: () => {
        cancelHashScroll();
        handle.dispose();
      },
    };
  },
};

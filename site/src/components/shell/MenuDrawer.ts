/**
 * The Menu drawer below 1024, its own chunk (`components.MenuDrawer`, src/components/shell/pages.ts): the
 * kit's Drawer is the shell's biggest part, and most readers never open it, so it loads on the first
 * press of Menu. Until then the App keeps an empty, hidden `#site-drawer` in its place, so the Menu
 * button's `aria-controls` always names something.
 *
 *   components.MenuDrawer(h, { key: "menu", props: { route, theme, open }, onEmit: { RequestedOpen, Closed, Settled, PressedSearch, PressedTheme } })
 */
import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import type { ThemeMode } from "../../contracts.ts";
import { AppRoute, toSiteRoute } from "../../routes.ts";
import { Drawer as SiteDrawer } from "../ui/Drawer.ts";
import { shellKitFor, type ShellKit } from "../ui/shellKit.ts";
import { PRIMARY_NAV, SHELL_IDS } from "./nav.ts";
import { brand, githubLink, navLink, type ShellState } from "./Shell.ts";

/**
 * The drawer below 1024: the site's `Drawer` (src/components/ui/Drawer.ts, the kit's Drawer): modal
 * (the page behind inert, focus kept inside), Escape, Close, a swipe left and the browser's close
 * request come back as `onDrawerClosed`.
 */
const drawerView = <M>(h: Html.H<M>, k: ShellKit<M>, s: Pick<ShellState<M>, "route" | "theme" | "drawerOpen" | "onSearch" | "onTheme" | "onMenu" | "onDrawerClosed" | "onDrawerSettled">) =>
  SiteDrawer(
    h,
    {
      key: "site-drawer",
      id: SHELL_IDS.drawer,
      // Kept in the page closed (hidden) once loaded, so the Menu button's aria-controls always names it.
      keepMounted: true,
      open: s.drawerOpen,
      label: "Menu",
      onOpenChange: (open) => (open ? s.onMenu : s.onDrawerClosed),
      onSettled: (open) => (open ? undefined : s.onDrawerSettled),
      head: [brand(k)],
      close: "Close menu",
    },
    [
      k.el("nav", { class: "site-drawer-nav", "aria-label": "Main navigation" }, [
        k.el("ul", { class: "site-drawer-list" }, PRIMARY_NAV.map((item) => k.el("li", {}, [navLink(k, item, s.route, "site-drawer-link")]))),
      ]),
      h.div.attrs({ class: "site-drawer-tools" }).children(
        h.button.attrs({ class: "ui-btn ui-btn--line", type: "button", "aria-haspopup": "dialog" }).on("click", s.onSearch).children("Search"),
        h.button
          .attrs({ class: "ui-btn ui-btn--line site-theme-switch theme-toggle", type: "button", "aria-pressed": s.theme === "dark" ? "true" : "false" })
          .on("click", s.onTheme)
          .children("Dark theme", h.span.attrs({ class: "site-theme-box", "aria-hidden": "true" })),
        githubLink(k, "ui-btn ui-btn--line"),
      ),
    ],
  );

export const MenuDrawerEvents = UiSchema.TaggedEnum({
  /** The drawer asked to open (the kit's trigger). */
  RequestedOpen: {},
  /** It closed itself: Escape, Close, a swipe, the browser. */
  Closed: {},
  /** It finished closing (focus has gone back). */
  Settled: {},
  PressedSearch: {},
  PressedTheme: {},
});

const MenuDrawerMessage = UiSchema.TaggedEnum({
  ChangedOpen: { open: Schema.Boolean },
  SettledClosed: {},
  PressedSearch: {},
  PressedTheme: {},
});

export const MenuDrawer = Html.component({
  name: "MenuDrawer",
  props: Schema.Struct({ route: AppRoute, theme: Schema.Literals(["light", "dark"]), open: Schema.Boolean }),
  model: Schema.Null,
  message: MenuDrawerMessage,
  events: MenuDrawerEvents,
}).make({
  init: () => null,
  update: {
    ChangedOpen: ($, { open }) => $.emit(open ? MenuDrawerEvents.RequestedOpen() : MenuDrawerEvents.Closed()),
    SettledClosed: ($) => $.emit(MenuDrawerEvents.Settled()),
    PressedSearch: ($) => $.emit(MenuDrawerEvents.PressedSearch()),
    PressedTheme: ($) => $.emit(MenuDrawerEvents.PressedTheme()),
  },
  view: (h) =>
    drawerView(h, shellKitFor(h), {
      route: toSiteRoute(h.props.route),
      theme: h.props.theme as ThemeMode,
      drawerOpen: h.props.open,
      onMenu: MenuDrawerMessage.ChangedOpen({ open: true }),
      onDrawerClosed: MenuDrawerMessage.ChangedOpen({ open: false }),
      onDrawerSettled: MenuDrawerMessage.SettledClosed(),
      onSearch: MenuDrawerMessage.PressedSearch(),
      onTheme: MenuDrawerMessage.PressedTheme(),
    }),
});


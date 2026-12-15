/**
 * Home page (`/`): renders `landingTree()` (tree.ts) through Foldkit and mounts the figures.
 *
 * The page is static content: every action on it is a link (the primary button, the in-page jumps
 * to #benchmarks, #install and the late-save cell, the playground links), so it works the same with
 * and without JavaScript; the router's link handling does the navigation. The install tabs are the
 * kit's static tabs; the tab for the visitor's system is chosen before the first render, and a click
 * on one is remembered for the visit (src/pages/downloads/installChoice.ts). The only imperative parts
 * are the figure hosts, mounted with `mountFigureHost` inside a Foldkit Mount (acquireRelease).
 *
 * Figures come from src/figures/host.ts: a ready figure is a host holding its card posed at the last
 * step (Fig 1 with its drawing; the others with the drawing's box reserved, loaded near the viewport);
 * `mountFigureHost` upgrades it in place and keeps the page's step lists in step. A figure that is not
 * ready renders its fallback in the tree and nothing is mounted for it.
 */
import "./landing.css";

import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { Command, Mount, Runtime, type Update } from "foldkit";
import type { Html, HtmlBuilder } from "foldkit/html";
import { defineMessageUnion } from "foldkit/message";

import { SITE_TITLES, setPageTitle, type PageView } from "../../contracts.ts";
import { toFoldkitElement } from "../../ui/foldkit.ts";
import { mountFigureHost } from "../../figures/host.ts";
import { figureIdOfMount } from "./figures.ts";
import { landingTree } from "./tree.ts";
import { initialInstallTab, watchInstallChoice } from "../downloads/installChoice.ts";

// ---------------------------------------------------------------------------------------------
// Program
// ---------------------------------------------------------------------------------------------

const Model = Schema.Struct({});
type Model = typeof Model.Type;

const Message = defineMessageUnion({
  CompletedSetTitle: {},
  MountedFigure: {},
});
type Message = typeof Message.Type;

const SetTitle = Command.define("SetTitle", {
  messages: [Message.CompletedSetTitle],
  execute: Effect.sync(() => {
    setPageTitle(SITE_TITLES.home);
    return Message.CompletedSetTitle();
  }),
});

const makeProgram = (container: HTMLElement) => {
  // The install tab for the visitor's system (or their earlier choice), fixed before the first render.
  const tree = landingTree({ target: "client", installTab: initialInstallTab() });

  const MountFigure = Mount.define("MountFigure", {
    messages: [Message.MountedFigure],
    execute: ({ element }) =>
      Effect.acquireRelease(
        Effect.sync(() => {
          if (!(element instanceof HTMLElement)) throw new Error("[home] a figure host must be an HTMLElement");
          return mountFigureHost(element);
        }),
        (handle) => Effect.sync(() => handle.destroy()),
      ).pipe(Effect.as(Message.MountedFigure())),
  });

  const update = (model: Model, message: Message): Update.Return<Model, Message> =>
    Message.match(message, {
      CompletedSetTitle: () => ({ model }),
      MountedFigure: () => ({ model }),
    });

  const view = (_model: Model, h: HtmlBuilder<Message>): Html =>
    toFoldkitElement(h, tree, {
      mount: (name) => {
        if (figureIdOfMount(name) === null) throw new Error(`[home] no mount handler for data-mount="${name}"`);
        return h.OnMount(MountFigure());
      },
    });

  return Runtime.makeElement({
    Model,
    init: () => ({ model: {}, commands: [SetTitle()] }),
    update,
    view,
    container,
  });
};

// ---------------------------------------------------------------------------------------------
// PageView
// ---------------------------------------------------------------------------------------------

export const landingPage: PageView = {
  id: "landing",
  mount: (container) => {
    const stopWatching = watchInstallChoice(document);
    const handle = Runtime.embed(makeProgram(container));
    return {
      dispose: () => {
        stopWatching();
        handle.dispose();
      },
    };
  },
};

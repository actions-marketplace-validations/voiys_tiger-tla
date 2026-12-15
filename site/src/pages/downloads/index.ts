/**
 * /downloads: renders `downloadsTree()` (tree.ts) through Foldkit.
 *
 * The page is static content. The install tabs are the kit's static tabs (behaviors.ts switches
 * them); the tab for the visitor's system is chosen once, before the first render, so the selection
 * never visibly changes after the page appears. A click on a tab is remembered for the visit
 * (installChoice.ts), so the reader's own choice also wins on the home page.
 */
import "./downloads.css";

import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { Command, Runtime, type Update } from "foldkit";
import type { Html, HtmlBuilder } from "foldkit/html";
import { defineMessageUnion } from "foldkit/message";

import { SITE_TITLES, setPageTitle, type PageView } from "../../contracts.ts";
import { toFoldkitElement } from "../../ui/foldkit.ts";
import { initialInstallTab, watchInstallChoice } from "./installChoice.ts";
import { downloadsTree } from "./tree.ts";

const Model = Schema.Struct({});
type Model = typeof Model.Type;

const Message = defineMessageUnion({
  CompletedSetTitle: {},
});
type Message = typeof Message.Type;

const SetTitle = Command.define("SetTitle", {
  messages: [Message.CompletedSetTitle],
  execute: Effect.sync(() => {
    setPageTitle(SITE_TITLES.downloads);
    return Message.CompletedSetTitle();
  }),
});

const makeProgram = (container: HTMLElement) => {
  const tree = downloadsTree({ target: "client", installTab: initialInstallTab() });

  const update = (model: Model, message: Message): Update.Return<Model, Message> =>
    Message.match(message, {
      CompletedSetTitle: () => ({ model }),
    });

  const view = (_model: Model, h: HtmlBuilder<Message>): Html => toFoldkitElement(h, tree);

  return Runtime.makeElement({
    Model,
    init: () => ({ model: {}, commands: [SetTitle()] }),
    update,
    view,
    container,
  });
};

export const downloadsPage: PageView = {
  id: "downloads",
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

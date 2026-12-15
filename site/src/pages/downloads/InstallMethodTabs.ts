/**
 * The install tabs, an Effect UI component: one tab per live install channel, each panel the channel's
 * quick start and its next step (installTabs.ts `installPanelWith`). /downloads draws it; the home
 * page draws it once it is ported (MIGRATION.md).
 *
 *   InstallMethodTabs(h, { key: "install", props: { initialTab: NEUTRAL_INSTALL_TAB } })
 *
 * - The server and the first render select `initialTab` (Shell: the server knows no visitor). In the
 *   browser, `init` asks for the visitor's tab (`DetectInstallTab`: the reader's choice this visit,
 *   else their system), so the selection may change once after the page appears; the panels share
 *   one box (equal height), so nothing moves.
 * - A selection is remembered for the visit (`RememberInstallTab`: memory + sessionStorage), so it
 *   carries between / and /downloads.
 */
import { Effect, Schema } from "effect";
import { Command, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { Tabs } from "../../components/ui/Tabs.ts";
import { kitFor } from "../../components/ui/kit.ts";
import { fmt, type ChannelId } from "../../facts.ts";
import { INSTALL_TABS } from "./copy.ts";
import { initialInstallTab, rememberInstallTab } from "./installChoice.ts";
import { INSTALL_TABS_ID, installPanelWith } from "./installTabs.ts";

const tabIds = fmt.installTabs().map((tab) => tab.id);
const [firstTab, ...otherTabs] = tabIds;
if (firstTab === undefined) throw new Error("[downloads] no live install tabs");

/** A live install tab (FACTS.channels, tab order). */
export const InstallTab = Schema.Literals([firstTab, ...otherTabs]);
export type InstallTab = typeof InstallTab.Type;

export const isInstallTab = (value: string): value is InstallTab => (tabIds as ReadonlyArray<string>).includes(value);

export const InstallMethodTabsMessage = UiSchema.TaggedEnum({
  SelectedInstallTab: { tab: InstallTab },
  DetectedInstallTab: { tab: InstallTab },
  CompletedRememberInstallTab: {},
});

export const DetectInstallTab = Command.make("DetectInstallTab", {}, () =>
  Effect.sync(() => {
    const tab: ChannelId = initialInstallTab();
    if (!isInstallTab(tab)) throw new Error(`[downloads] the visitor's install tab "${tab}" is not a live tab`);
    return InstallMethodTabsMessage.DetectedInstallTab({ tab });
  }),
);

export const RememberInstallTab = Command.make("RememberInstallTab", { args: { tab: InstallTab } }, ({ tab }) =>
  Effect.sync(() => {
    rememberInstallTab(tab);
    return InstallMethodTabsMessage.CompletedRememberInstallTab();
  }),
);

export const InstallMethodTabs = Html.component({
  name: "InstallMethodTabs",
  props: Schema.Struct({ initialTab: InstallTab }),
  model: Schema.Struct({ tab: InstallTab }),
  message: InstallMethodTabsMessage,
}).make({
  init: ($) => $.set({ tab: $.props.initialTab }).run(DetectInstallTab.make()),
  update: {
    SelectedInstallTab: ($, { tab }) => $.evolve({ tab }).run(RememberInstallTab.make({ tab })),
    DetectedInstallTab: ($, { tab }) => $.evolve({ tab }),
    CompletedRememberInstallTab: ($) => $.model,
  },
  view: (h, model) => {
    const k = kitFor(h);
    return Tabs(h, {
      id: INSTALL_TABS_ID,
      label: INSTALL_TABS.label,
      value: model.tab,
      equalHeight: true,
      items: fmt.installTabs().map((channel) => {
        if (!isInstallTab(channel.id)) throw new Error(`[downloads] ${channel.id} is not an install tab`);
        return { value: channel.id, label: channel.tab.label, panel: installPanelWith(k, channel) };
      }),
      onSelect: (tab) => InstallMethodTabsMessage.SelectedInstallTab({ tab }),
    });
  },
});

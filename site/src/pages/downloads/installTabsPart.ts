/**
 * The install tabs as a part of their own chunk (`Component.lazy`): if its code does not arrive, the tabs'
 * box says so with Reload (`failureFallback`) and the rest of the page stays. The import below is the only
 * reference to InstallMethodTabs.ts a page may hold, or the bundler pulls it back into the page's chunk.
 *
 *   InstallTabsPart(h, { key: "install", props: { initialTab: NEUTRAL_INSTALL_TAB }, fallback: failureFallback(h, Message.ClickedReload(), false) })
 */
import { Component } from "effect/ui";

export const InstallTabsPart = Component.lazy("InstallMethodTabs", () => import("./InstallMethodTabs.ts").then((module) => module.InstallMethodTabs));

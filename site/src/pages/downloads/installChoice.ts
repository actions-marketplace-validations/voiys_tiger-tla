/**
 * Which install tab to select, and remembering the reader's own choice: what InstallMethodTabs'
 * Commands run in the browser (`DetectInstallTab`, `RememberInstallTab`).
 *
 *   initialInstallTab()          // the reader's choice this visit, else the tab for their system
 *   rememberInstallTab("npm")    // the reader picked a tab
 *
 * The choice is kept in sessionStorage: it holds across / and /downloads and a reload in the same tab.
 * A storage failure is logged and the choice is then this page's only (detection decides next time).
 */
import { fmt, type ChannelId } from "../../facts.ts";
import { detectOs } from "../../ui/platform.ts";

const STORAGE_KEY = "tiger-tla-install-tab";

const isLiveTab = (id: string): id is ChannelId => fmt.installTabs().some((tab) => tab.id === id);

const readStored = (): ChannelId | null => {
  try {
    const value = window.sessionStorage.getItem(STORAGE_KEY);
    return value !== null && isLiveTab(value) ? value : null;
  } catch (error) {
    console.warn("[downloads] cannot read the remembered install tab (sessionStorage unavailable):", error);
    return null;
  }
};

/** Records the reader's own choice for the visit. */
export const rememberInstallTab = (id: ChannelId): void => {
  try {
    window.sessionStorage.setItem(STORAGE_KEY, id);
  } catch (error) {
    console.warn("[downloads] the install tab is remembered for this page only (sessionStorage unavailable):", error);
  }
};

/** The tab to select once the page is in the browser: the reader's choice this visit, else the one for their system. */
export const initialInstallTab = (): ChannelId =>
  readStored() ?? fmt.defaultChannelFor(detectOs(navigator as Navigator & { readonly userAgentData?: { readonly platform?: string } }));

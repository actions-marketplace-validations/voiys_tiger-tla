/**
 * Client only: which install tab to select, and remembering the reader's own choice.
 *
 *   initialInstallTab()            // before the first render: the reader's choice, else detectOs(navigator)
 *   const stop = watchInstallChoice(document)   // in a page's mount(); call stop() in dispose()
 *
 * The reader's manual choice wins over detection for the rest of the visit: it is kept in memory
 * (survives client navigation between / and /downloads) and in sessionStorage (survives a reload in
 * the same tab). A storage failure is logged and the in-memory choice still holds.
 */
import { fmt, type ChannelId } from "../../facts.ts";
import { INSTALL_TABS_ID, installTabIdOf } from "./installTabs.ts";
import { detectOs } from "./os.ts";

const STORAGE_KEY = "tiger-tla-install-tab";

let chosen: ChannelId | null = null;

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

/** Records the reader's own choice for the visit (memory + sessionStorage). */
export const rememberInstallTab = (id: ChannelId): void => store(id);

function store(id: ChannelId): void {
  chosen = id;
  try {
    window.sessionStorage.setItem(STORAGE_KEY, id);
  } catch (error) {
    console.warn("[downloads] install tab remembered for this page view only (sessionStorage unavailable):", error);
  }
}

/** The tab to select at first render: the reader's choice this visit, else the one for their system. */
export const initialInstallTab = (): ChannelId => {
  chosen ??= readStored();
  return chosen ?? fmt.defaultChannelFor(detectOs(navigator as Navigator & { readonly userAgentData?: { readonly platform?: string } }));
};

/**
 * Records a click on an install tab (keyboard selection clicks the tab too, behaviors.ts) as the
 * reader's choice. Listens on `root` (the document: a page container is replaced by Foldkit on boot).
 */
export const watchInstallChoice = (root: Document | HTMLElement): (() => void) => {
  const onClick = (event: Event): void => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const tab = target.closest<HTMLElement>(`#${INSTALL_TABS_ID} [role="tab"]`);
    if (tab === null) return;
    const id = installTabIdOf(tab.id);
    if (id === null) throw new Error(`[downloads] an install tab with an unknown id: ${tab.id}`);
    store(id);
  };
  root.addEventListener("click", onClick);
  return () => root.removeEventListener("click", onClick);
};

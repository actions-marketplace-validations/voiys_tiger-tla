/** The reader's platform, read in the browser only (a Command or a Mount, never a view). */

/** Apple platforms show ⌘ for the shortcuts, others Ctrl. */
export const isApplePlatform = (): boolean => {
  const data = (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData;
  const platform = data?.platform ?? navigator.platform ?? "";
  return /mac|iphone|ipad|ipod/i.test(platform);
};

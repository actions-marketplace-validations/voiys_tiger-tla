/**
 * The reader's platform, the one place the site reads it. The functions are pure over a `PlatformProbe`;
 * the browser passes `navigator` (a Command or a Mount, never a view). index.html's first-paint script
 * repeats `usesAppleKeys` before any module loads, and src/theme/firstPaint.test.ts runs it against this.
 *
 *   usesAppleKeys(navigator)   // ⌘ in a shortcut hint, else Ctrl
 *   detectOs(navigator)        // "macos" | "windows" | "linux" | "other", for the install tabs
 *
 * `detectOs`'s order of evidence: `navigator.userAgentData.platform` (Chromium: "macOS", "Windows",
 * "Linux", "Android", "Chrome OS", ...), then `navigator.platform` ("MacIntel", "Win32", "Linux x86_64"),
 * then `navigator.userAgent`. iPadOS Safari calls itself a Mac on both of the last two: a "Mac" with a
 * touch screen is an iPad, so it is "other". Android's `navigator.platform` says "Linux …", so a Linux
 * answer is checked against the user agent for Android and ChromeOS. Anything not recognised is "other"
 * (the install tabs then pick npm).
 */
import type { VisitorOs } from "../facts.ts";

/** The parts of `navigator` the platform is read from (all optional: old browsers lack some). */
export interface PlatformProbe {
  readonly userAgentData?: { readonly platform?: string } | undefined;
  readonly platform?: string;
  readonly userAgent?: string;
  readonly maxTouchPoints?: number;
}

/** The platform's name: the client hint, else `navigator.platform`, else "". */
export const platformName = (probe: PlatformProbe): string => {
  const hinted = probe.userAgentData?.platform ?? "";
  return hinted !== "" ? hinted : (probe.platform ?? "");
};

/** Apple platforms (macOS, iOS, iPadOS) show ⌘ in a shortcut hint, others Ctrl. */
export const usesAppleKeys = (probe: PlatformProbe): boolean => /mac|iphone|ipad|ipod/i.test(platformName(probe));

/** `usesAppleKeys` for this browser. */
export const isApplePlatform = (): boolean => usesAppleKeys(navigator);

const PHONE_OR_TABLET = /Android|iPhone|iPad|iPod|Mobile/i;
const CHROME_OS = /\bCrOS\b/;

const fromName = (name: string, probe: PlatformProbe): VisitorOs | null => {
  const ua = probe.userAgent ?? "";
  if (/^mac/i.test(name)) return (probe.maxTouchPoints ?? 0) > 1 ? "other" : "macos";
  if (/^win/i.test(name)) return "windows";
  if (/^linux/i.test(name)) return PHONE_OR_TABLET.test(ua) || CHROME_OS.test(ua) ? "other" : "linux";
  if (/^(android|ios|iphone|ipad|ipod|chrome ?os|chromium ?os|cros)/i.test(name)) return "other";
  return null;
};

const fromUserAgent = (probe: PlatformProbe): VisitorOs => {
  const ua = probe.userAgent ?? "";
  if (PHONE_OR_TABLET.test(ua) || CHROME_OS.test(ua)) return "other";
  if (/Windows NT|Win64|Win32/.test(ua)) return "windows";
  if (/Macintosh|Mac OS X/.test(ua)) return (probe.maxTouchPoints ?? 0) > 1 ? "other" : "macos";
  if (/Linux/.test(ua)) return "linux";
  return "other";
};

export const detectOs = (probe: PlatformProbe): VisitorOs => {
  const hinted = probe.userAgentData?.platform?.trim() ?? "";
  if (hinted !== "") {
    const fromHint = fromName(hinted, probe);
    if (fromHint !== null) return fromHint;
  }
  const platform = probe.platform?.trim() ?? "";
  if (platform !== "") {
    const fromPlatform = fromName(platform, probe);
    if (fromPlatform !== null) return fromPlatform;
  }
  return fromUserAgent(probe);
};

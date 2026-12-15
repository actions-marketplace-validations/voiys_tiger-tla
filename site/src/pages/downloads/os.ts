/**
 * The visitor's operating system, reduced to what the install tabs need. One small, pure function
 * so it can be tested with real user-agent strings; the client passes it `navigator`.
 *
 *   detectOs(navigator)   // "macos" | "windows" | "linux" | "other"
 *
 * Order of evidence: `navigator.userAgentData.platform` (Chromium: "macOS", "Windows", "Linux",
 * "Android", "Chrome OS", ...), then `navigator.platform` ("MacIntel", "Win32", "Linux x86_64"),
 * then `navigator.userAgent`. iPadOS Safari calls itself a Mac on both of the last two: a "Mac"
 * with a touch screen is an iPad, so it is "other". Android's `navigator.platform` says "Linux …",
 * so a Linux answer is checked against the user agent for Android and ChromeOS. Anything not
 * recognised is "other" (the install tabs then pick npm).
 */
import type { VisitorOs } from "../../facts.ts";

/** The parts of `navigator` the detection reads (all optional: old browsers lack some). */
export interface OsProbe {
  readonly userAgentData?: { readonly platform?: string } | undefined;
  readonly platform?: string;
  readonly userAgent?: string;
  readonly maxTouchPoints?: number;
}

const PHONE_OR_TABLET = /Android|iPhone|iPad|iPod|Mobile/i;
const CHROME_OS = /\bCrOS\b/;

const fromName = (name: string, probe: OsProbe): VisitorOs | null => {
  const ua = probe.userAgent ?? "";
  if (/^mac/i.test(name)) return (probe.maxTouchPoints ?? 0) > 1 ? "other" : "macos";
  if (/^win/i.test(name)) return "windows";
  if (/^linux/i.test(name)) return PHONE_OR_TABLET.test(ua) || CHROME_OS.test(ua) ? "other" : "linux";
  if (/^(android|ios|iphone|ipad|ipod|chrome ?os|chromium ?os|cros)/i.test(name)) return "other";
  return null;
};

const fromUserAgent = (probe: OsProbe): VisitorOs => {
  const ua = probe.userAgent ?? "";
  if (PHONE_OR_TABLET.test(ua) || CHROME_OS.test(ua)) return "other";
  if (/Windows NT|Win64|Win32/.test(ua)) return "windows";
  if (/Macintosh|Mac OS X/.test(ua)) return (probe.maxTouchPoints ?? 0) > 1 ? "other" : "macos";
  if (/Linux/.test(ua)) return "linux";
  return "other";
};

export const detectOs = (probe: OsProbe): VisitorOs => {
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

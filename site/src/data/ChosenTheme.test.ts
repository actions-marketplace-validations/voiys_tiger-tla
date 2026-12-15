import { describe, expect, test } from "bun:test";
import { Layer } from "effect";

import { PresetSource } from "./PresetSource.ts";
import { ShareSource } from "./ShareSource.ts";
import { SiteOrigin } from "./SiteOrigin.ts";
import { ChosenTheme } from "./ChosenTheme.ts";
import { THEME_COOKIE, themeFromCookie } from "../theme/theme.ts";
import { renderAppHtml } from "../server/render.ts";
import { serve } from "../../test/support/golden.ts";
import { WasmClient } from "../wasm/WasmClient.ts";

const data = (theme: "light" | "dark" | null) =>
  Layer.mergeAll(ShareSource.memory([]), PresetSource.memory({ groups: [], presets: [] }), SiteOrigin.at("https://tiger-tla.test"), ChosenTheme.at(theme), WasmClient.layer);

describe("the chosen theme", () => {
  test("is read from the Cookie header, and nothing else is a choice", () => {
    expect(themeFromCookie(null)).toBeNull();
    expect(themeFromCookie("")).toBeNull();
    expect(themeFromCookie(`${THEME_COOKIE}=dark`)).toBe("dark");
    expect(themeFromCookie(`a=1; ${THEME_COOKIE}=light; b=2`)).toBe("light");
    expect(themeFromCookie(`${THEME_COOKIE}=purple`)).toBeNull();
    expect(themeFromCookie(`x${THEME_COOKIE}=dark`)).toBeNull();
  });

  test("the App starts in it: the served toggle says dark is on", async () => {
    const dark = await renderAppHtml("/downloads", data("dark"));
    expect(dark).toMatch(/<button class="site-icon-btn theme-toggle"[^>]* aria-pressed="true"/);
    expect(dark).toContain('"theme":"dark","themeChosen":true');
    const none = await renderAppHtml("/downloads", data(null));
    expect(none).toMatch(/<button class="site-icon-btn theme-toggle"[^>]* aria-pressed="false"/);
    expect(none).toContain('"themeChosen":false');
  });

  test("the Worker's page carries it on <html>, from the request's cookie", async () => {
    const served = await serve("/downloads", { cookie: `${THEME_COOKIE}=dark` });
    expect(served.html).toContain('<html lang="en" data-theme="dark">');
    const plain = await serve("/downloads");
    expect(plain.html).toContain('<html lang="en">');
  });
});

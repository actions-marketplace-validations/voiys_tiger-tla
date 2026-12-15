/**
 * A small Chrome DevTools Protocol driver for the browser scripts in this folder: one headless Chrome, one
 * tab per check, keys and clicks as the browser's own input events, and requests that can be made to fail.
 *
 *   const browser = await launchChrome();
 *   const tab = await browser.tab({ width: 1440, height: 900 });
 *   await tab.goto(`${BASE}/docs`);
 *   await tab.press("Tab");
 *   const id = await tab.eval<string>("document.activeElement.id");
 *   await browser.close();
 */
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn, type Subprocess } from "bun";

type Json = Record<string, unknown>;

interface CdpEvent {
  readonly method: string;
  readonly params: Json;
  readonly sessionId?: string;
}

export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const findChrome = (): string => {
  const candidates = [process.env.SITE_CHROME, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome", "/usr/bin/chromium"].filter(
    (c): c is string => typeof c === "string" && c !== "",
  );
  const found = candidates.find((c) => existsSync(c));
  if (found === undefined) throw new Error(`no Chrome found; tried ${candidates.join(", ")} (set SITE_CHROME)`);
  return found;
};

class Cdp {
  private nextId = 1;
  private readonly pending = new Map<number, { resolve: (v: Json) => void; reject: (e: Error) => void; method: string }>();
  private readonly listeners = new Set<(e: CdpEvent) => void>();

  constructor(private readonly ws: WebSocket) {
    ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(String(ev.data)) as { id?: number; result?: Json; error?: { message: string }; method?: string; params?: Json; sessionId?: string };
      if (typeof msg.id === "number") {
        const p = this.pending.get(msg.id);
        if (p === undefined) return;
        this.pending.delete(msg.id);
        if (msg.error !== undefined) p.reject(new Error(`${p.method}: ${msg.error.message}`));
        else p.resolve(msg.result ?? {});
      } else if (typeof msg.method === "string") {
        const event: CdpEvent = { method: msg.method, params: msg.params ?? {}, ...(msg.sessionId === undefined ? {} : { sessionId: msg.sessionId }) };
        for (const listener of this.listeners) listener(event);
      }
    });
    ws.addEventListener("close", () => {
      for (const p of this.pending.values()) p.reject(new Error(`CDP socket closed during ${p.method}`));
      this.pending.clear();
    });
  }

  send(method: string, params: Json = {}, sessionId?: string): Promise<Json> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, method });
      this.ws.send(JSON.stringify({ id, method, params, ...(sessionId === undefined ? {} : { sessionId }) }));
    });
  }

  on(listener: (e: CdpEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  close(): void {
    this.ws.close();
  }
}

/** The keys the scripts press, as CDP key events want them. */
const KEYS: Record<string, { key: string; code: string; keyCode: number; text?: string }> = {
  Tab: { key: "Tab", code: "Tab", keyCode: 9 },
  Enter: { key: "Enter", code: "Enter", keyCode: 13, text: "\r" },
  Escape: { key: "Escape", code: "Escape", keyCode: 27 },
  k: { key: "k", code: "KeyK", keyCode: 75, text: "k" },
};

export interface Viewport {
  readonly width: number;
  readonly height: number;
  readonly mobile?: boolean;
}

export class Tab {
  readonly consoleErrors: Array<string> = [];
  /** Uncaught exceptions in the page. */
  readonly pageErrors: Array<string> = [];
  private loaded = false;
  private readonly blocked: Array<RegExp> = [];

  constructor(
    private readonly cdp: Cdp,
    private readonly sessionId: string,
  ) {
    cdp.on((e) => {
      if (e.sessionId !== sessionId) return;
      if (e.method === "Page.loadEventFired") this.loaded = true;
      if (e.method === "Runtime.consoleAPICalled" && e.params.type === "error") {
        const args = (e.params.args as Array<{ value?: unknown; description?: string }>).map((a) => a.description ?? JSON.stringify(a.value)).join(" ");
        this.consoleErrors.push(args);
      }
      if (e.method === "Runtime.exceptionThrown") {
        const details = e.params.exceptionDetails as { text: string; exception?: { description?: string } };
        this.pageErrors.push(details.exception?.description ?? details.text);
      }
      if (e.method === "Fetch.requestPaused") {
        const request = e.params.request as { url: string };
        const requestId = String(e.params.requestId);
        const fail = this.blocked.some((pattern) => pattern.test(request.url));
        void (fail ? this.send("Fetch.failRequest", { requestId, errorReason: "Failed" }) : this.send("Fetch.continueRequest", { requestId }));
      }
    });
  }

  send(method: string, params: Json = {}): Promise<Json> {
    return this.cdp.send(method, params, this.sessionId);
  }

  /** Every later request whose URL matches fails, as a blocked or offline chunk does. */
  async block(pattern: RegExp): Promise<void> {
    this.blocked.push(pattern);
    await this.send("Fetch.enable", { patterns: [{ urlPattern: "*" }] });
  }

  async eval<T>(expression: string): Promise<T> {
    const r = await this.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails !== undefined) throw new Error(`eval failed: ${expression.slice(0, 80)}: ${JSON.stringify(r.exceptionDetails)}`);
    return (r.result as { value: T }).value;
  }

  async goto(url: string, settleMs = 800): Promise<void> {
    this.loaded = false;
    await this.send("Page.navigate", { url });
    const deadline = Date.now() + 20_000;
    while (!this.loaded) {
      if (Date.now() > deadline) throw new Error(`load timeout for ${url}`);
      await sleep(50);
    }
    await sleep(settleMs);
  }

  async viewport(v: Viewport): Promise<void> {
    await this.send("Emulation.setDeviceMetricsOverride", { width: v.width, height: v.height, deviceScaleFactor: 1, mobile: v.mobile ?? false });
  }

  async press(name: keyof typeof KEYS, modifiers = 0): Promise<void> {
    const k = KEYS[name];
    if (k === undefined) throw new Error(`no key ${name}`);
    const base = { key: k.key, code: k.code, windowsVirtualKeyCode: k.keyCode, modifiers };
    await this.send("Input.dispatchKeyEvent", { type: "keyDown", ...base, ...(k.text === undefined || modifiers !== 0 ? {} : { text: k.text }) });
    await this.send("Input.dispatchKeyEvent", { type: "keyUp", ...base });
  }

  async type(text: string): Promise<void> {
    for (const ch of text) await this.send("Input.dispatchKeyEvent", { type: "char", text: ch });
  }

  /** A real mouse click at the centre of the first shown element `selector` matches (it takes focus, as a reader's does). */
  async click(selector: string): Promise<void> {
    const at = await this.centre(selector);
    for (const type of ["mousePressed", "mouseReleased"]) await this.send("Input.dispatchMouseEvent", { type, x: at.x, y: at.y, button: "left", clickCount: 1 });
  }

  /** A finger's tap at the centre of the first shown element `selector` matches (touch is turned on for it). */
  async tap(selector: string): Promise<void> {
    const at = await this.centre(selector);
    await this.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
    await this.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: at.x, y: at.y }] });
    await this.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  }

  private async centre(selector: string): Promise<{ x: number; y: number }> {
    const at = await this.eval<{ x: number; y: number } | null>(
      `(() => { const e = [...document.querySelectorAll(${JSON.stringify(selector)})].find((x) => x.getClientRects().length > 0 && getComputedStyle(x).visibility !== "hidden"); if (!e) return null; e.scrollIntoView({ block: "center" }); const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`,
    );
    if (at === null) throw new Error(`nothing shown matches ${selector}`);
    return at;
  }

  /** Follows a same-site link as a reader's click would (BrowserRouter takes it). */
  async follow(href: string): Promise<void> {
    await this.eval(`(() => { const a = Object.assign(document.createElement("a"), { href: ${JSON.stringify(href)} }); document.body.append(a); a.click(); a.remove(); })()`);
  }

  /** The focused element, as `tag#id.class`. */
  active(): Promise<string> {
    return this.eval<string>(`(() => { const a = document.activeElement; return a ? a.tagName + (a.id ? "#" + a.id : "") + (a.className && typeof a.className === "string" ? "." + a.className.split(" ")[0] : "") : "none"; })()`);
  }
}

export interface Browser {
  readonly tab: (viewport: Viewport, setup?: (tab: Tab) => Promise<void>) => Promise<Tab>;
  readonly close: () => Promise<void>;
}

/** One headless Chrome with a fresh profile; every tab gets its own browser context (no shared storage or cookies). */
export const launchChrome = async (): Promise<Browser> => {
  const profile = mkdtempSync(join(tmpdir(), "site-cdp-"));
  const chrome: Subprocess = spawn(
    [findChrome(), "--headless", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check", "--hide-scrollbars", "--disable-gpu", "about:blank"],
    { stdout: "ignore", stderr: "pipe" },
  );
  const stderr = chrome.stderr;
  if (!(stderr instanceof ReadableStream)) throw new Error("chrome stderr is not a pipe");
  const reader = stderr.getReader();
  let log = "";
  let wsUrl: string | null = null;
  const deadline = Date.now() + 15_000;
  while (wsUrl === null) {
    if (Date.now() > deadline) throw new Error(`chrome did not report a DevTools URL:\n${log}`);
    const { value, done } = await reader.read();
    if (done) throw new Error(`chrome exited early:\n${log}`);
    log += new TextDecoder().decode(value);
    wsUrl = /DevTools listening on (ws:\/\/\S+)/.exec(log)?.[1] ?? null;
  }
  reader.releaseLock();
  const ws = new WebSocket(wsUrl);
  await new Promise<void>((resolve, reject) => {
    ws.addEventListener("open", () => resolve(), { once: true });
    ws.addEventListener("error", () => reject(new Error(`cannot connect to ${wsUrl}`)), { once: true });
  });
  const cdp = new Cdp(ws);
  return {
    tab: async (viewport, setup) => {
      const { browserContextId } = (await cdp.send("Target.createBrowserContext")) as { browserContextId: string };
      const { targetId } = (await cdp.send("Target.createTarget", { url: "about:blank", browserContextId })) as { targetId: string };
      const { sessionId } = (await cdp.send("Target.attachToTarget", { targetId, flatten: true })) as { sessionId: string };
      const tab = new Tab(cdp, sessionId);
      await Promise.all([tab.send("Page.enable"), tab.send("Runtime.enable")]);
      await tab.viewport(viewport);
      if (setup !== undefined) await setup(tab);
      return tab;
    },
    close: async () => {
      cdp.close();
      chrome.kill();
      await chrome.exited;
      rmSync(profile, { recursive: true, force: true });
    },
  };
};

/**
 * The site's origin for absolute URLs (canonical, Open Graph, JSON-LD), from the request: the Worker's
 * `edge.origin` (`env.SITE_ORIGIN`, or the request's own on localhost). The App reads it once, on the
 * server, into its Model (src/App.ts), and every page gets it as a prop (`PageProps`, src/routes.ts), so a
 * page's `head` stays pure and the browser keeps the server's value through hydration.
 *
 *   SiteOrigin.at(edge.origin)     // the Worker (server/seo.ts), in the render's data Layer
 *   SiteOrigin.layer               // the browser (entry.ts): only the hydrated root's props read it, and
 *                                  // the App keeps the server's value from its state
 */
import { Context, Layer } from "effect";

export class SiteOrigin extends Context.Service<SiteOrigin, { readonly origin: string }>()("tiger/data/SiteOrigin") {
  /** A known origin: the Worker's, or a test's. */
  static readonly at = (origin: string) => {
    if (!/^https?:\/\/[^/]+$/.test(origin)) throw new Error(`[SiteOrigin] "${origin}" is not an origin (scheme and host, no path)`);
    return Layer.succeed(this, { origin });
  };

  /** The browser's: the page's own origin, read when the Layer is built (entry.ts, in the browser only). */
  static readonly layer = Layer.sync(this, () => {
    const location = (globalThis as { readonly location?: { readonly origin?: string } }).location;
    if (location?.origin === undefined) throw new Error("[SiteOrigin] SiteOrigin.layer is the browser's: there is no location here (the Worker uses SiteOrigin.at)");
    return { origin: location.origin };
  });
}

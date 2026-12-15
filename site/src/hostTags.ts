/**
 * Every custom element the App's views leave for their own code to draw in (MIGRATION.md section 5).
 * entry.ts defines each one before hydration (a defined custom element keeps nodes the view does not
 * declare), and the Worker's registry (src/server/hosts.ts) says how each is filled: one entry per tag,
 * checked by the type. Browser-safe: no filler is imported here.
 */
export const HOST_TAGS = ["tiger-figure", "tiger-toy", "tiger-state-graph", "tiger-editor", "tiger-graph"] as const;
export type HostTag = (typeof HOST_TAGS)[number];

/** The element the Worker renders the App into, and the script that carries its state (entry.ts hydrates from both). */
export const APP_CONTAINER_ID = "app";
export const APP_STATE_ID = "app-state";

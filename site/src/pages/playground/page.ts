/**
 * /playground and /p/:id on Effect UI (MIGRATION.md section 3): `PlaygroundPageNoDeps` with its services.
 *
 * - The Studio (the editor, the graph, the checker lease) is built per instance (`local: true`): leaving
 *   the page disposes it, and its mounts and Commands share that one Studio.
 * - The share API, the clipboard, the live region and the queries' fetchers are the page's own Layers.
 */
import { Layer } from "effect";
import { Component } from "effect/ui";

import { Announce } from "../../status/Announce.ts";
import { Clipboard } from "../../ui/Clipboard.ts";
import { CopyShareLink, CreateShare } from "./commands.ts";
import { PlaygroundPageNoDeps } from "./PlaygroundPage.ts";
import { GetPreset, GetShare, ListPresets } from "./queries.ts";
import { studioLayer } from "./studioService.ts";

const pageLayer = Layer.mergeAll(
  CreateShare.layer,
  CopyShareLink.layer.pipe(Layer.provide(Clipboard.layer)),
  Announce.layer,
  GetShare.layer,
  GetPreset.layer,
  ListPresets.layer,
);

export const Page = PlaygroundPageNoDeps.pipe(Component.provide(studioLayer, { local: true }), Component.provide(pageLayer));

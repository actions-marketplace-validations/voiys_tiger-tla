/** The lab's browser entry, as src/entry.ts: the host tags defined first, then hydration over the served page. */
import { Effect, Layer } from "effect";
import type { Renderer } from "effect/ui";
import { HtmlHydrate } from "effect/ui/html";

import { HOST_TAGS } from "../../../hostTags.ts";
import { Lab } from "./Lab.ts";

for (const tag of HOST_TAGS) if (customElements.get(tag) === undefined) customElements.define(tag, class extends HTMLElement {});

const container = document.getElementById("app");
if (container === null) throw new Error("[lab] no #app");
const stateScript = document.getElementById("app-state");
if (stateScript === null) throw new Error("[lab] no #app-state");
const state = JSON.parse(stateScript.textContent ?? "") as Renderer.State;

Layer.launch(HtmlHydrate.hydrate(Lab, {}, container, state)).pipe(Effect.runFork);

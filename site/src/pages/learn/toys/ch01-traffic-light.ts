/**
 * Chapter 1 toy: a traffic light. A flat line drawing of a signal head (three
 * lenses under visors: red top, yellow middle, green bottom) and a cycle dial
 * whose needle points at the colour showing. The lit lens is filled ink with
 * short rays; the others are open circles. Once the checker has run, a lens no
 * situation ever reaches is drawn dashed and marked "never lit".
 *
 * Primary: "Cycle the light" plays Next twice from the start, so the reader
 * watches green go straight to red and back. DOM only inside the mount.
 */
import type { ToyController, ToyMountContext } from "../../../contracts.ts";
import { createSpringSet, r2, svg } from "../engine/motion.ts";
import { parseStateText, unquote } from "../engine/spec.ts";
import { createToyFrame } from "./frame.ts";

const LENSES = [
  { color: "red", y: 64, angle: 240 },
  { color: "yellow", y: 132, angle: 120 },
  { color: "green", y: 200, angle: 0 },
] as const;

/** Init of the chapter's spec (learn.test.ts pins it to the checker's first state). */
export const TRAFFIC_INITIAL: Readonly<Record<string, string>> = { light: '"green"' };

/** One plain sentence for a state of the traffic light spec. */
export const describeTrafficLight = (values: Readonly<Record<string, string>>): string => {
  const light = unquote(values.light);
  return light === "" ? "The light has no colour yet." : `The light is ${light}.`;
};

/** Short node label for the state graph. */
export const labelTrafficLight = (values: Readonly<Record<string, string>>): string => unquote(values.light) || "?";

export const mountTrafficLightToy = (host: HTMLElement, initial: ToyMountContext): ToyController => {
  let ctx = initial;
  let unwrappedAngle = 0;
  const frame = createToyFrame(host, ctx, {
    viewBox: "51 19 299 248",
    stageLabel: "A traffic light with a red, a yellow and a green lens, and a dial that points at the colour showing.",
    readoutVars: ["light"],
    initialValues: TRAFFIC_INITIAL,
  });
  const stage = frame.stage;

  // Pole, head and visors.
  stage.append(
    svg("path", { class: "k-line", d: "M 92 248 V 266 M 60 266 H 124" }),
    svg("rect", { class: "k-body", x: 52, y: 20, width: 80, height: 228 }),
  );
  const lenses = LENSES.map((lens) => {
    const rays = svg("g", { class: "k-thin", "data-hidden": "true" });
    for (let i = 0; i < 8; i += 1) {
      const a = (i * Math.PI) / 4;
      rays.append(svg("line", { x1: r2(92 + Math.cos(a) * 31), y1: r2(lens.y + Math.sin(a) * 31), x2: r2(92 + Math.cos(a) * 36), y2: r2(lens.y + Math.sin(a) * 36) }));
    }
    const disc = svg("circle", { class: "k-hole", cx: 92, cy: lens.y, r: 24 });
    const visor = svg("path", { class: "k-line", d: `M 64 ${lens.y - 18} Q 92 ${lens.y - 40} 120 ${lens.y - 18}` });
    const name = svg("text", { class: "k-text", x: 146, y: lens.y + 5 }, lens.color);
    const never = svg("text", { class: "k-text k-text--muted", x: 146, y: lens.y + 23, "data-hidden": "true" }, "never lit");
    stage.append(rays, disc, visor, name, never);
    return { ...lens, rays, disc, never };
  });

  // Cycle dial: the needle always turns forward, green -> yellow -> red -> green.
  const dial = { x: 288, y: 132 };
  stage.append(svg("circle", { class: "k-body", cx: dial.x, cy: dial.y, r: 50 }));
  for (const lens of LENSES) {
    const rad = ((lens.angle - 90) * Math.PI) / 180;
    stage.append(
      svg("line", { class: "k-line", x1: r2(dial.x + Math.cos(rad) * 40), y1: r2(dial.y + Math.sin(rad) * 40), x2: r2(dial.x + Math.cos(rad) * 50), y2: r2(dial.y + Math.sin(rad) * 50) }),
      svg("text", { class: "k-text", x: r2(dial.x + Math.cos(rad) * 66), y: r2(dial.y + Math.sin(rad) * 66 + 5), "text-anchor": "middle" }, lens.color.charAt(0).toUpperCase()),
    );
  }
  const needle = svg("g", { transform: `translate(${dial.x} ${dial.y})` }, svg("line", { class: "k-line", x1: 0, y1: 6, x2: 0, y2: -34 }), svg("circle", { class: "k-solid", r: 4 }));
  stage.append(needle);

  frame.primary("Cycle the light", ["Next", "Next"]);
  const steps = frame.chrome.group("Steps");
  frame.action("Next", "One step", steps);
  frame.reset();

  const springs = createSpringSet((get) => {
    needle.setAttribute("transform", `translate(${dial.x} ${dial.y}) rotate(${r2(get("angle"))})`);
  });

  const render = (): void => {
    frame.sync(ctx);
    const values = frame.values();
    const light = unquote(values.light);
    const reached = frame.ready() ? new Set((ctx.wasmResult?.states_text ?? []).map((text) => unquote(parseStateText(text).light))) : null;
    for (const lens of lenses) {
      const on = lens.color === light;
      lens.disc.setAttribute("class", on ? "k-solid" : "k-hole");
      lens.rays.dataset.hidden = on ? "false" : "true";
      const never = reached !== null && !reached.has(lens.color);
      lens.disc.style.strokeDasharray = never ? "4 4" : "";
      lens.never.dataset.hidden = never ? "false" : "true";
    }
    const target = LENSES.find((lens) => lens.color === light)?.angle;
    if (target !== undefined) {
      const current = ((unwrappedAngle % 360) + 360) % 360;
      let delta = target - current;
      if (delta < 0) delta += 360;
      unwrappedAngle += delta;
      springs.set("angle", unwrappedAngle);
    }
    const missing = reached === null ? [] : LENSES.filter((lens) => !reached.has(lens.color)).map((lens) => lens.color);
    frame.say(
      missing.length === 0
        ? describeTrafficLight(values)
        : `${describeTrafficLight(values)} No step ever makes it ${missing.join(" or ")}.`,
    );
  };

  springs.set("angle", 0, true);
  render();

  return {
    update: (next) => {
      ctx = { ...ctx, ...next };
      render();
    },
    destroy: () => {
      springs.destroy();
      frame.destroy();
    },
  };
};

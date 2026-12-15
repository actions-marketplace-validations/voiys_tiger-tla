/**
 * Stepper runtime for anatomy figures. No kit, no framework, DOM touched only inside functions
 * (module scope is Worker-safe: `posedSvg` and `translateFor` are pure and used server-side).
 *
 * It finds `<g data-part>` and `<text data-text>` in the art and, per step, writes:
 * `transform` (eased between poses, one rAF loop that stops when settled or offscreen),
 * `data-on` and `textContent` (on arrival), the readout, the "Step n of N" text, aria value text,
 * `data-violated` on the card, and one sentence to the polite live region.
 * Reduced motion and offscreen: instant. No idle tour.
 */
import type { FigureArt, Point3, Pose, StepperModel } from "./types.ts";

export interface StepperOptions {
  readonly initialStep?: number;
  /** Autoplay delay between steps, ms. Autoplay only starts on request. */
  readonly playMs?: number;
  /** Transition length between neighbouring steps, ms. */
  readonly tweenMs?: number;
  readonly onStep?: (step: number) => void;
}

export interface StepperController {
  readonly step: () => number;
  readonly count: () => number;
  readonly goTo: (step: number, options?: { readonly instant?: boolean }) => void;
  readonly next: () => void;
  readonly prev: () => void;
  readonly play: () => void;
  readonly pause: () => void;
  /** Swap the model (variant switch, live result). Keeps the step when it still exists unless `step` is given. */
  readonly setModel: (model: StepperModel, options?: { readonly step?: number; readonly instant?: boolean }) => void;
  readonly destroy: () => void;
}

const STILL = "(prefers-reduced-motion: reduce)";
const ease = (t: number): number => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const fine = (value: number): number => Math.round(value * 100) / 100;
const ZERO: Point3 = [0, 0, 0];

export const lerpMove = (from: Pose, to: Pose, t: number): Pose["move"] => {
  const out: Record<string, Point3> = {};
  for (const key of new Set([...Object.keys(from.move), ...Object.keys(to.move)])) {
    const a = from.move[key] ?? ZERO;
    const b = to.move[key] ?? ZERO;
    out[key] = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  }
  return out;
};

/** Pure: the screen translate for a world offset ("" for none). */
export const translateFor = (axes: FigureArt["axes"], [dx, dy, dz]: Point3): string => {
  const x = axes.x[0] * dx + axes.y[0] * dy + axes.z[0] * dz;
  const y = axes.x[1] * dx + axes.y[1] * dy + axes.z[1] * dz;
  return fine(x) === 0 && fine(y) === 0 ? "" : `translate(${fine(x)} ${fine(y)})`;
};

/** Pure: the art posed at `step`, for the Worker's no-JS HTML and the first paint. Throws on unknown keys. */
export const posedSvg = (art: FigureArt, model: StepperModel, step: number): string => {
  const pose = model.stateAt(step);
  const parts = new Set([...art.svg.matchAll(/<g data-part="([^"]+)"/g)].map((match) => match[1]!));
  const texts = new Set([...art.svg.matchAll(/<text[^>]* data-text="([^"]+)"/g)].map((match) => match[1]!));
  for (const key of [...Object.keys(pose.move), ...Object.keys(pose.on)]) if (!parts.has(key)) throw new Error(`pose names part "${key}", which the art has no <g data-part> for`);
  for (const key of Object.keys(pose.text)) if (!texts.has(key)) throw new Error(`pose names text "${key}", which the art has no <text data-text> for`);
  const escape = (text: string): string => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return art.svg
    .replace(/<g data-part="([^"]+)"([^>]*)>/g, (_whole, id: string, rest: string) => {
      const move = pose.move[id];
      const transform = move ? translateFor(art.axes, move) : "";
      const cleaned = rest.replace(/ transform="[^"]*"| data-on=""/g, "");
      return `<g data-part="${id}"${cleaned}${transform ? ` transform="${transform}"` : ""}${pose.on[id] ? ' data-on=""' : ""}>`;
    })
    .replace(/(<text[^>]* data-text="([^"]+)"[^>]*>)[^<]*(<\/text>)/g, (whole, open: string, id: string, close: string) =>
      pose.text[id] === undefined ? whole : `${open}${escape(pose.text[id]!)}${close}`,
    );
};

function required<T extends Element>(root: Element, selector: string): T {
  const found = root.querySelector<T>(selector);
  if (!found) throw new Error(`[figure] card is missing ${selector} (render it with figureCardHtml)`);
  return found;
}

export function mountStepper(root: HTMLElement, art: FigureArt, initial: StepperModel, options: StepperOptions = {}): StepperController {
  const stage = required<HTMLElement>(root, "[data-stage]");
  const readout = required<HTMLElement>(root, "[data-readout]");
  const status = required<HTMLElement>(root, "[data-status]");
  const stepCount = required<HTMLElement>(root, "[data-stepcount]");
  const control = (name: string): HTMLButtonElement | null => root.querySelector<HTMLButtonElement>(`[data-control="${name}"]`);
  const playButton = control("play");

  // The SVG may already be in the DOM (server or first paint); only parse it when it is not.
  if (!stage.querySelector("svg")) stage.innerHTML = art.svg;
  const parts = new Map<string, SVGGElement>();
  for (const node of stage.querySelectorAll<SVGGElement>("g[data-part]")) parts.set(node.dataset.part!, node);
  const texts = new Map<string, SVGTextElement>();
  for (const node of stage.querySelectorAll<SVGTextElement>("text[data-text]")) texts.set(node.dataset.text!, node);

  const still = window.matchMedia(STILL);
  const tweenMs = options.tweenMs ?? 520;
  const playMs = options.playMs ?? 1400;

  let model = initial;
  const clamp = (step: number): number => Math.max(0, Math.min(model.count - 1, Math.round(step)));
  let current = clamp(options.initialStep ?? 0);
  let shown: Pose["move"] = model.stateAt(current).move;
  let from: Pose["move"] = shown;
  let started = -1;
  let span = tweenMs;
  let frame = 0;
  let visible = false;
  let playTimer = 0;
  let playing = false;

  const checkKeys = (pose: Pose): void => {
    for (const key of [...Object.keys(pose.move), ...Object.keys(pose.on)]) if (!parts.has(key)) throw new Error(`[figure] pose names part "${key}" but the art has no <g data-part="${key}">`);
    for (const key of Object.keys(pose.text)) if (!texts.has(key)) throw new Error(`[figure] pose names text "${key}" but the art has no <text data-text="${key}">`);
  };
  const writeMove = (move: Pose["move"]): void => {
    for (const [id, node] of parts) {
      const offset = move[id];
      if (!offset) continue;
      const text = translateFor(art.axes, offset);
      if (text) {
        if (node.getAttribute("transform") !== text) node.setAttribute("transform", text);
      } else node.removeAttribute("transform");
    }
  };
  const setDisabled = (name: string, disabled: boolean): void => {
    const button = control(name);
    if (button) button.setAttribute("aria-disabled", disabled ? "true" : "false");
  };
  const writeDiscrete = (step: number): void => {
    const pose = model.stateAt(step);
    checkKeys(pose);
    for (const [id, node] of parts) node.toggleAttribute("data-on", Boolean(pose.on[id]));
    for (const [id, node] of texts) {
      const value = pose.text[id];
      if (value !== undefined && node.textContent !== value) node.textContent = value;
    }
    const info = model.infoAt(step);
    readout.textContent = info.readout;
    stepCount.textContent = `Step ${step + 1} of ${model.count}`;
    root.toggleAttribute("data-violated", info.violated);
    stage.setAttribute("aria-valuemin", "1");
    stage.setAttribute("aria-valuemax", String(model.count));
    stage.setAttribute("aria-valuenow", String(step + 1));
    stage.setAttribute("aria-valuetext", `Step ${step + 1} of ${model.count}. ${info.spoken}`);
    setDisabled("first", step === 0);
    setDisabled("prev", step === 0);
    setDisabled("next", step === model.count - 1);
    setDisabled("last", step === model.count - 1);
  };
  const announce = (step: number): void => {
    status.textContent = `Step ${step + 1} of ${model.count}. ${model.infoAt(step).spoken}`;
  };

  const tick = (now: number): void => {
    frame = 0;
    // Start the clock on the first frame: rAF timestamps and performance.now() differ, and t < 0 would extrapolate.
    if (started < 0) started = now;
    const t = still.matches ? 1 : Math.min(1, Math.max(0, (now - started) / span));
    const goal = model.stateAt(current);
    shown = t >= 1 ? goal.move : (model.between ?? lerpMove)({ move: from, on: {}, text: {} }, goal, ease(t));
    writeMove(shown);
    if (t < 1 && visible) frame = requestAnimationFrame(tick);
    else if (t >= 1) writeDiscrete(current);
    else {
      // Went offscreen mid-tween: land now.
      shown = goal.move;
      writeMove(shown);
      writeDiscrete(current);
    }
  };
  const kick = (): void => {
    if (!frame) frame = requestAnimationFrame(tick);
  };
  const land = (step: number): void => {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    shown = model.stateAt(step).move;
    writeMove(shown);
    writeDiscrete(step);
  };

  const goTo = (step: number, { instant = false } = {}): void => {
    const next = clamp(step);
    if (next === current && !instant) return;
    span = tweenMs * Math.min(2, Math.sqrt(Math.max(1, Math.abs(next - current))));
    from = shown;
    current = next;
    started = -1;
    if (instant || still.matches || !visible) land(next);
    else kick();
    announce(next);
    options.onStep?.(next);
  };

  const setPlayLabel = (label: "Play" | "Pause"): void => {
    if (!playButton) return;
    playButton.textContent = label;
    playButton.setAttribute("aria-label", label === "Play" ? "Play the trace" : "Pause");
    playButton.dataset.playing = label === "Pause" ? "true" : "false";
  };
  const pause = (): void => {
    playing = false;
    window.clearTimeout(playTimer);
    setPlayLabel("Play");
  };
  const play = (): void => {
    if (current >= model.count - 1) goTo(0, { instant: true });
    playing = true;
    setPlayLabel("Pause");
    const stepOn = (): void => {
      if (!playing) return;
      if (current >= model.count - 1) return pause();
      goTo(current + 1);
      playTimer = window.setTimeout(stepOn, playMs);
    };
    playTimer = window.setTimeout(stepOn, playMs / 2);
  };

  const onKey = (event: KeyboardEvent): void => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    let to: number | null = null;
    if (event.key === "ArrowRight" || event.key === "ArrowUp" || event.key === "PageDown") to = current + 1;
    else if (event.key === "ArrowLeft" || event.key === "ArrowDown" || event.key === "PageUp") to = current - 1;
    else if (event.key === "Home") to = 0;
    else if (event.key === "End") to = model.count - 1;
    else if (event.key === " " || event.key === "k") {
      event.preventDefault();
      if (playing) pause();
      else play();
      return;
    }
    if (to === null) return;
    event.preventDefault();
    pause();
    goTo(to);
  };
  const onClick = (event: MouseEvent): void => {
    const button = (event.target as Element | null)?.closest<HTMLElement>("[data-control]");
    if (!button || button.getAttribute("aria-disabled") === "true") return;
    const name = button.dataset.control;
    if (name === "play") {
      if (playing) pause();
      else play();
      return;
    }
    pause();
    if (name === "first") goTo(0);
    else if (name === "prev") goTo(current - 1);
    else if (name === "next") goTo(current + 1);
    else if (name === "last") goTo(model.count - 1);
  };
  const observer = new IntersectionObserver(
    (entries) => {
      visible = Boolean(entries[entries.length - 1]?.isIntersecting);
      if (visible && frame === 0 && started >= 0) kick();
    },
    { rootMargin: "120px 0px" },
  );

  stage.addEventListener("keydown", onKey);
  root.addEventListener("click", onClick);
  observer.observe(stage);
  land(current);

  return {
    step: () => current,
    count: () => model.count,
    goTo,
    next: () => goTo(current + 1),
    prev: () => goTo(current - 1),
    play,
    pause,
    setModel: (next, { step, instant = true } = {}) => {
      pause();
      model = next;
      const target = clamp(step ?? current);
      from = shown;
      current = target;
      started = -1;
      if (instant || still.matches || !visible) land(target);
      else kick();
      announce(target);
      options.onStep?.(target);
    },
    destroy: () => {
      pause();
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      observer.disconnect();
      stage.removeEventListener("keydown", onKey);
      root.removeEventListener("click", onClick);
    },
  };
}

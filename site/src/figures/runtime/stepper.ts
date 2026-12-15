/**
 * Stepper runtime for anatomy figures. No kit, no framework, DOM touched only inside functions
 * (module scope is Worker-safe: `posedSvg` and `translateFor` are pure and used server-side).
 *
 * It finds `<g data-part>` and `<text data-text>` in the art and, per step, writes:
 * `transform` (eased between poses, one rAF loop that stops when settled or offscreen), `data-on` and the
 * parts' `textContent` and `data-violated` on the card (on arrival); and at once, with the slider's aria
 * values: the readout, the position text (the plate's one counter), the sentence and Play's label.
 *
 * Behaviour (DESIGN 3a "Figures"): opens on the LAST step; nothing moves until the reader asks; Play
 * from the last step starts again from the first and stops at the end; the live region is written
 * only when the step changes while focus is not on the stage (the focused slider speaks its own
 * value text); reduced motion and offscreen are instant.
 */
import { playText, positionText, readoutText, spokenText } from "./chrome.ts";
import { DEFAULT_TERMS, inTerms, type FigureTerms } from "./terms.ts";
import type { FigureArt, Point3, Pose, StepInfo, StepperModel } from "./types.ts";

export interface StepperOptions {
  /** Step to open on. Default: the last step (the violation is visible without a click). */
  readonly initialStep?: number;
  /** Autoplay delay between steps, ms. Autoplay only starts on request. */
  readonly playMs?: number;
  /** Transition length between neighbouring steps, ms. */
  readonly tweenMs?: number;
  /** A step was asked for (a key, a button, Play, `goTo`, `setModel`): fires at once, before the parts move. */
  readonly onStep?: (step: number) => void;
  /**
   * The drawing came to rest on `step`: the tween ended, or the move was instant (reduced motion, offscreen,
   * `instant`). A move interrupted by another never lands; the later one does. Not called for the first frame.
   */
  readonly onLanded?: (step: number) => void;
  /**
   * True when the focused element already says the step (a step list item the reader just pressed):
   * then the live region stays quiet, as it does for the focused stage.
   */
  readonly speaksForItself?: (focused: Element | null) => boolean;
  /** The word set the step words are said in (runtime/terms.ts). Default "snapshot". */
  readonly terms?: FigureTerms;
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
  /**
   * A bare stage (chrome.ts figureStageHtml, `data-plate="none"`) has no readout, counter or live region: the
   * page says each step itself. A card must have them.
   */
  const bare = root.dataset.plate === "none";
  const readout = bare ? root.querySelector<HTMLElement>("[data-readout]") : required<HTMLElement>(root, "[data-readout]");
  const status = bare ? root.querySelector<HTMLElement>("[data-status]") : required<HTMLElement>(root, "[data-status]");
  /** The position text lives in the control row: a card without controls (data-controls="none") has none. */
  const stepCount = root.querySelector<HTMLElement>("[data-stepcount]");
  if (!stepCount && root.dataset.controls !== "none" && !bare) throw new Error("[figure] card is missing [data-stepcount] (render it with figureCardHtml)");
  const control = (name: string): HTMLButtonElement | null => root.querySelector<HTMLButtonElement>(`[data-control="${name}"]`);
  const playButton = control("play");
  /** The step line (chrome.ts saysHtml): the current sentence; its sizers keep the box. Optional. */
  const say = root.querySelector<HTMLElement>("[data-say]");
  const stageLabel = stage.dataset.label ?? stage.getAttribute("aria-label");
  if (!stageLabel) throw new Error("[figure] the stage has no data-label (render the card with figureCardHtml)");

  // The SVG may already be in the DOM (server or first paint); only parse it when it is not, or when the
  // stage only holds the reserved box (svg[data-reserve], same viewBox: swapping it moves nothing).
  if (stage.querySelector("[data-reserve]") || !stage.querySelector("svg")) stage.innerHTML = art.svg;
  const parts = new Map<string, SVGGElement>();
  for (const node of stage.querySelectorAll<SVGGElement>("g[data-part]")) parts.set(node.dataset.part!, node);
  const texts = new Map<string, SVGTextElement>();
  for (const node of stage.querySelectorAll<SVGTextElement>("text[data-text]")) texts.set(node.dataset.text!, node);

  // Every step word goes through the card's terms: no path writes a slot.
  const terms = options.terms ?? DEFAULT_TERMS;
  const wordsAt = (of: StepperModel, step: number): StepInfo => {
    const info = of.infoAt(step);
    return { ...info, readout: inTerms(info.readout, terms), spoken: inTerms(info.spoken, terms), ...(info.position !== undefined ? { position: inTerms(info.position, terms) } : {}) };
  };
  const still = window.matchMedia(STILL);
  const tweenMs = options.tweenMs ?? 520;
  const playMs = options.playMs ?? 1400;

  let model = initial;
  const lastStep = (): number => model.count - 1;
  const clamp = (step: number): number => Math.max(0, Math.min(lastStep(), Math.round(step)));
  let current = clamp(options.initialStep ?? lastStep());
  let shown: Pose["move"] = model.stateAt(current).move;
  /** Where the running tween started from, and the clock of its first frame (-1 before it). */
  let from: Pose["move"] = shown;
  let started = -1;
  /** True while a tween toward `current` is still to be drawn. Only this may (re)start the frame loop. */
  let tweening = false;
  let span = tweenMs;
  let frame = 0;
  let visible = false;
  let playTimer = 0;
  let playing = false;
  let destroyed = false;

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
  const syncPlay = (): void => {
    if (!playButton) return;
    const label = playText(playing, current, model.count);
    if (playButton.textContent !== label) playButton.textContent = label;
    playButton.dataset.playing = playing ? "true" : "false";
  };
  /**
   * The step's value and words, written the moment the step changes, with the slider's value: what assistive
   * tech hears, the controls' ends, the counter, the readout and the sentence. Only the drawing (its parts,
   * lamps and digits) moves to the step over the tween, so no word on the card ever trails the slider, through
   * interrupted moves, Replay and reduced motion (QA: "Step 4 of 4" showed for a second after First).
   */
  const writeAria = (step: number): void => {
    const info = wordsAt(model, step);
    stage.setAttribute("aria-valuemin", "1");
    stage.setAttribute("aria-valuemax", String(model.count));
    stage.setAttribute("aria-valuenow", String(step + 1));
    stage.setAttribute("aria-valuetext", spokenText(info, step, model.count));
    if (readout) readout.textContent = readoutText(info.readout);
    if (say && say.textContent !== info.spoken) say.textContent = info.spoken;
    if (stepCount) stepCount.textContent = positionText(info, step, model.count);
    setDisabled("first", step === 0);
    setDisabled("prev", step === 0);
    setDisabled("next", step === lastStep());
    setDisabled("last", step === lastStep());
    syncPlay();
  };
  /** What the drawing shows: lands with the parts (lamps, digits); the words follow the value (writeAria). */
  const writeDiscrete = (step: number): void => {
    const pose = model.stateAt(step);
    checkKeys(pose);
    for (const [id, node] of parts) node.toggleAttribute("data-on", Boolean(pose.on[id]));
    for (const [id, node] of texts) {
      const value = pose.text[id];
      if (value !== undefined && node.textContent !== value) node.textContent = value;
    }
    root.toggleAttribute("data-violated", model.infoAt(step).violated);
    writeAria(step);
  };
  /** The focused slider announces its own value text; anything else (a button, Play) needs the live region. */
  /**
   * A model the card was not rendered with (a live result) may say longer sentences, readouts or positions:
   * add them to the sizers now, so a box changes (if at all) when the model is swapped, never on a step.
   */
  const addSizers = (box: Element | null | undefined, className: string, tag: string, texts: Iterable<string>): void => {
    if (!box) return;
    const known = new Set([...box.children].filter((node) => node.classList.contains(className)).map((node) => node.textContent));
    for (const text of texts) {
      if (known.has(text)) continue;
      known.add(text);
      const sizer = (root.ownerDocument ?? document).createElement(tag);
      sizer.className = className;
      sizer.setAttribute("aria-hidden", "true");
      sizer.textContent = text;
      box.append(sizer);
    }
  };
  const sizeSaysFor = (next: StepperModel): void => {
    const infos = Array.from({ length: next.count }, (_, step) => wordsAt(next, step));
    addSizers(say?.parentElement, "fig-say-size", "p", infos.map((info) => info.spoken));
    if (readout?.parentElement?.classList.contains("fig-stack")) addSizers(readout.parentElement, "fig-size", "span", infos.map((info) => readoutText(info.readout)));
    if (stepCount?.parentElement?.classList.contains("fig-stack")) addSizers(stepCount.parentElement, "fig-size", "span", infos.map((info, step) => positionText(info, step, next.count)));
  };
  const announce = (step: number): void => {
    const doc = root.ownerDocument ?? document;
    if (!status || doc.activeElement === stage || options.speaksForItself?.(doc.activeElement)) return;
    status.textContent = spokenText(wordsAt(model, step), step, model.count);
  };

  /** Draw `step` at rest now: stops any tween, so nothing can replay toward it later. */
  const land = (step: number, { first = false } = {}): void => {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    tweening = false;
    started = -1;
    shown = model.stateAt(step).move;
    from = shown;
    writeMove(shown);
    writeDiscrete(step);
    if (!first) options.onLanded?.(step);
  };
  const tick = (now: number): void => {
    frame = 0;
    if (!tweening) return;
    // Offscreen or reduced motion: land now (and forget the tween).
    if (!visible || still.matches) return land(current);
    // Start the clock on the first frame: rAF timestamps and performance.now() differ, and t < 0 would extrapolate.
    if (started < 0) started = now;
    const t = Math.min(1, Math.max(0, (now - started) / span));
    if (t >= 1) return land(current);
    shown = (model.between ?? lerpMove)({ move: from, on: {}, text: {} }, model.stateAt(current), ease(t));
    writeMove(shown);
    frame = requestAnimationFrame(tick);
  };
  const kick = (): void => {
    if (!frame) frame = requestAnimationFrame(tick);
  };

  const goTo = (step: number, { instant = false } = {}): void => {
    const next = clamp(step);
    if (next === current && !instant) return;
    span = tweenMs * Math.min(2, Math.sqrt(Math.max(1, Math.abs(next - current))));
    from = shown;
    current = next;
    started = -1;
    // Asked for first, landed after (at once when the move is instant).
    options.onStep?.(next);
    if (instant || still.matches || !visible) land(next);
    else {
      tweening = true;
      writeAria(next);
      kick();
    }
    announce(next);
  };

  const pause = (): void => {
    playing = false;
    window.clearTimeout(playTimer);
    syncPlay();
  };
  const play = (): void => {
    if (playing) return;
    // Replay: from the last step, start again from the first.
    if (current >= lastStep()) goTo(0, { instant: true });
    playing = true;
    syncPlay();
    const stepOn = (): void => {
      if (!playing) return;
      goTo(current + 1);
      // At the end Play stops; its label becomes "Replay".
      if (current >= lastStep()) pause();
      else playTimer = window.setTimeout(stepOn, playMs);
    };
    playTimer = window.setTimeout(stepOn, playMs / 2);
  };

  const onKey = (event: KeyboardEvent): void => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    let to: number | null = null;
    if (event.key === "ArrowRight" || event.key === "ArrowUp" || event.key === "PageUp") to = current + 1;
    else if (event.key === "ArrowLeft" || event.key === "ArrowDown" || event.key === "PageDown") to = current - 1;
    else if (event.key === "Home") to = 0;
    else if (event.key === "End") to = lastStep();
    else if (event.key === " ") {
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
    else if (name === "last") goTo(lastStep());
    else throw new Error(`[figure] unknown control "${name}"`);
  };
  const observer = new IntersectionObserver(
    (entries) => {
      visible = Boolean(entries[entries.length - 1]?.isIntersecting);
      // Only a tween that is still owed may restart the loop; a landed step never replays.
      if (visible && tweening && frame === 0) kick();
    },
    { rootMargin: "120px 0px" },
  );

  // Upgrade the card: the stage becomes the slider, the controls work (CSS: .fig-root[data-mounted]).
  const controls = [...root.querySelectorAll<HTMLButtonElement>("[data-control]")];
  for (const button of controls) button.removeAttribute("disabled");
  stage.setAttribute("tabindex", "0");
  stage.setAttribute("role", "slider");
  stage.setAttribute("aria-label", stageLabel);
  stage.addEventListener("keydown", onKey);
  root.addEventListener("click", onClick);
  observer.observe(stage);
  sizeSaysFor(model);
  land(current, { first: true });
  root.setAttribute("data-mounted", "");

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
      sizeSaysFor(next);
      const target = clamp(step ?? current);
      from = shown;
      current = target;
      started = -1;
      options.onStep?.(target);
      if (instant || still.matches || !visible) land(target);
      else {
        tweening = true;
        writeAria(target);
        kick();
      }
      announce(target);
    },
    destroy: () => {
      if (destroyed) return;
      destroyed = true;
      pause();
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      tweening = false;
      observer.disconnect();
      stage.removeEventListener("keydown", onKey);
      root.removeEventListener("click", onClick);
      // Back to the inert card: nothing focusable that does nothing.
      root.removeAttribute("data-mounted");
      for (const button of controls) button.setAttribute("disabled", "");
      for (const name of ["tabindex", "role", "aria-label", "aria-valuemin", "aria-valuemax", "aria-valuenow", "aria-valuetext"]) stage.removeAttribute(name);
    },
  };
}

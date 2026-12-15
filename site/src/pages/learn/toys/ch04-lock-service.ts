/**
 * Chapter 4 toy: a lock server and three clients. The server is a key cabinet
 * with one hook; each client is a terminal with its status under it. A client
 * that holds the lock has a key drawn beside it. When the Grant bug lets a
 * second client hold the lock, that second key is drawn red and the sentence
 * says two clients hold it at once.
 *
 * Primary: "Replay the race" plays the order the checker finds. Each client
 * has Request, Grant and Release buttons that fire the exact action
 * (`Grant("c2")`). DOM only inside the mount.
 */
import type { ToyController, ToyMountContext } from "../../../contracts.ts";
import { createSpringSet, r2, svg } from "../engine/motion.ts";
import { parseFunctionValue, unquote } from "../engine/toyKit.ts";
import { createToyFrame } from "./frame.ts";

const CLIENTS = [
  { id: "c1", x: 64, y: 196 },
  { id: "c2", x: 190, y: 196 },
  { id: "c3", x: 316, y: 196 },
] as const;
const SERVER = { x: 190, y: 64 } as const;

/** The race the checker reports for the starter spec (learn.test.ts replays it on the real graph). */
export const LOCK_RACE: ReadonlyArray<string> = ['Request("c1")', 'Grant("c1")', 'Request("c2")', 'Grant("c2")'];

/** Init of the chapter's spec (learn.test.ts pins it to the checker's first state). */
export const LOCK_INITIAL: Readonly<Record<string, string>> = { holder: '"none"', status: '[c1 |-> "idle", c2 |-> "idle", c3 |-> "idle"]' };

const holdersOf = (values: Readonly<Record<string, string>>): ReadonlyArray<string> => {
  const status = parseFunctionValue(values.status);
  return CLIENTS.filter((client) => unquote(status[client.id]) === "holding").map((client) => client.id);
};

export const describeLockService = (values: Readonly<Record<string, string>>): string => {
  const status = parseFunctionValue(values.status);
  const holders = holdersOf(values);
  const waiting = CLIENTS.filter((client) => unquote(status[client.id]) === "waiting").map((client) => client.id);
  const who = holders.length === 0 ? "Nobody holds the lock." : holders.length === 1 ? `${holders[0]} holds the lock.` : `${holders.join(" and ")} both hold the lock at once.`;
  const queue = waiting.length === 0 ? "" : ` ${waiting.join(" and ")} ${waiting.length === 1 ? "is" : "are"} waiting for it.`;
  return `${who}${queue}`;
};

export const labelLockService = (values: Readonly<Record<string, string>>): string => {
  const status = parseFunctionValue(values.status);
  const mark = (state: string): string => ({ idle: "·", waiting: "w", holding: "H" })[state] ?? "?";
  return CLIENTS.map((client) => `${client.id.slice(1)}${mark(unquote(status[client.id]))}`).join(" ");
};

/** A key, bow on the left, centered on 0,0. */
const keyShape = (): ReadonlyArray<SVGElement> => [
  svg("circle", { cx: -10, cy: 0, r: 6 }),
  svg("path", { d: "M -4 0 H 14 M 9 0 V 5 M 14 0 V 4", fill: "none" }),
];

export const mountLockServiceToy = (host: HTMLElement, initial: ToyMountContext): ToyController => {
  let ctx = initial;
  const frame = createToyFrame(host, ctx, {
    viewBox: "29 -2 322 256",
    stageLabel: "A lock server with one key hook, wired to three client terminals, c1, c2 and c3. A client that holds the lock has a key beside it.",
    readoutVars: ["holder", "status"],
    initialValues: LOCK_INITIAL,
  });
  const stage = frame.stage;

  for (const client of CLIENTS) stage.append(svg("path", { class: "k-soft", d: `M ${SERVER.x} ${SERVER.y + 36} V 132 H ${client.x} V ${client.y - 30}` }));
  stage.append(
    svg("rect", { class: "k-body", x: SERVER.x - 56, y: SERVER.y - 44, width: 112, height: 80 }),
    svg("text", { class: "k-text k-text--muted", x: SERVER.x, y: SERVER.y - 52, "text-anchor": "middle" }, "lock server"),
    svg("path", { class: "k-line", d: `M ${SERVER.x - 8} ${SERVER.y - 20} q 8 -10 16 0` }),
  );
  const hookKey = svg("g", { class: "k-line", transform: `translate(${SERVER.x} ${SERVER.y + 6})` }, ...keyShape());
  stage.append(hookKey);

  const clients = CLIENTS.map((client) => {
    const status = svg("text", { class: "k-text k-text--muted", x: client.x, y: client.y + 52, "text-anchor": "middle" }, "idle");
    const key = svg("g", { class: "k-line", transform: `translate(${client.x + 50} ${client.y})`, "data-hidden": "true" }, ...keyShape());
    stage.append(
      svg("rect", { class: "k-body", x: client.x - 34, y: client.y - 30, width: 68, height: 52 }),
      svg("rect", { class: "k-hole", x: client.x - 26, y: client.y - 22, width: 52, height: 26 }),
      svg("text", { class: "k-text", x: client.x, y: client.y - 4, "text-anchor": "middle" }, client.id),
      svg("path", { class: "k-line", d: `M ${client.x - 18} ${client.y + 22} V ${client.y + 30} H ${client.x + 18} V ${client.y + 22}` }),
      status,
      key,
    );
    return { ...client, status, key };
  });

  frame.primary("Replay the race", LOCK_RACE);
  for (const client of CLIENTS) {
    const group = frame.chrome.group(client.id);
    frame.action(`Request("${client.id}")`, "Request", group);
    frame.action(`Grant("${client.id}")`, "Grant", group);
    frame.action(`Release("${client.id}")`, "Release", group);
  }
  frame.reset();

  const springs = createSpringSet((get) => {
    for (const client of clients) client.key.setAttribute("transform", `translate(${r2(client.x + 50)} ${r2(client.y - 8 * get(`lift:${client.id}`))})`);
  });

  const render = (): void => {
    frame.sync(ctx);
    const values = frame.values();
    const status = parseFunctionValue(values.status);
    const holders = holdersOf(values);
    // The key that should not exist belongs to the client whose Grant made the second holder.
    const granted = /^Grant\("(c\d)"\)$/.exec(ctx.activeAction ?? "")?.[1];
    const culprit = holders.length > 1 ? (granted !== undefined && holders.includes(granted) ? granted : holders[holders.length - 1]) : null;
    for (const client of clients) {
      const state = unquote(status[client.id]) || "idle";
      client.status.textContent = state;
      const holds = holders.includes(client.id);
      client.key.dataset.hidden = holds ? "false" : "true";
      client.key.setAttribute("class", client.id === culprit ? "k-bad" : "k-line");
      springs.set(`lift:${client.id}`, holds ? 1 : 0);
    }
    hookKey.dataset.hidden = holders.length === 0 ? "false" : "true";
    frame.say(describeLockService(values), holders.length > 1 ? "violated" : null);
  };

  for (const client of CLIENTS) springs.set(`lift:${client.id}`, 0, true);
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

/**
 * Chapter 2 toy: the last ticket. A box office with a counter that shows how
 * many tickets are left and the one ticket on its shelf, and two buyers
 * (Alice, Bob) who walk a lane from browsing to buying to done. A buyer who
 * is done holds a ticket. When the count drops below 0 the second ticket is
 * drawn red and the count turns red: one more ticket was sold than existed.
 *
 * Primary: "Replay the race" plays the order the checker finds (both check,
 * then both buy). DOM only inside the mount.
 */
import type { ToyController, ToyMountContext } from "../../../contracts.ts";
import { createSpringSet, r2, svg } from "../engine/motion.ts";
import { intValue, unquote } from "../engine/toyKit.ts";
import { createToyFrame } from "./frame.ts";

const BUYERS = [
  { key: "alice", name: "Alice", y: 70 },
  { key: "bob", name: "Bob", y: 170 },
] as const;
const STATION_X: Readonly<Record<string, number>> = { browsing: 20, buying: 104, done: 188 };
const OFFICE_X = 280;

/** The race the checker reports for the starter spec (learn.test.ts replays it on the real graph). */
export const LAST_TICKET_RACE: ReadonlyArray<string> = ["AliceChecks", "BobChecks", "AliceBuys", "BobBuys"];

/** Init of the chapter's spec (learn.test.ts pins it to the checker's first state). */
export const LAST_TICKET_INITIAL: Readonly<Record<string, string>> = { tickets: "1", alice: '"browsing"', bob: '"browsing"' };

const BUYER_SENTENCE: Readonly<Record<string, (name: string) => string>> = {
  browsing: (name) => `${name} is browsing.`,
  buying: (name) => `${name} saw a ticket left and is buying it.`,
  done: (name) => `${name} has bought a ticket.`,
};

export const describeLastTicket = (values: Readonly<Record<string, string>>): string => {
  const tickets = intValue(values, "tickets");
  const count =
    tickets === 1
      ? "One ticket is left."
      : tickets === 0
        ? "No tickets are left."
        : tickets < 0
          ? `The count is ${tickets}: one more ticket was sold than there was.`
          : `${Number.isNaN(tickets) ? "?" : tickets} tickets are left.`;
  const buyers = BUYERS.map((buyer) => BUYER_SENTENCE[unquote(values[buyer.key])]?.(buyer.name) ?? `${buyer.name} is ${unquote(values[buyer.key])}.`);
  return [count, ...buyers].join(" ");
};

export const labelLastTicket = (values: Readonly<Record<string, string>>): string => {
  const short = (value: string | undefined): string => ({ browsing: "–", buying: "buy", done: "done" })[unquote(value)] ?? "?";
  return `${values.tickets ?? "?"} · A ${short(values.alice)} · B ${short(values.bob)}`;
};

/** A ticket stub (rectangle with a notch on each side), centered on 0,0. */
const ticketPath = (w: number, h: number): string => {
  const x = w / 2;
  const y = h / 2;
  const n = 5;
  return `M ${-x} ${-y} H ${x} V ${-n} A ${n} ${n} 0 0 0 ${x} ${n} V ${y} H ${-x} V ${n} A ${n} ${n} 0 0 0 ${-x} ${-n} Z`;
};

export const mountLastTicketToy = (host: HTMLElement, initial: ToyMountContext): ToyController => {
  let ctx = initial;
  const frame = createToyFrame(host, ctx, {
    viewBox: "0 0 380 240",
    stageLabel: "A box office with one ticket and a counter of tickets left, and two buyers, Alice and Bob, each on a lane from browsing to buying to done.",
    readoutVars: ["tickets", "alice", "bob"],
    initialValues: LAST_TICKET_INITIAL,
  });
  const stage = frame.stage;

  // Box office: a booth with a counter window and a shelf.
  stage.append(
    svg("rect", { class: "k-body", x: OFFICE_X, y: 24, width: 88, height: 196 }),
    svg("path", { class: "k-line", d: `M ${OFFICE_X - 8} 24 H ${OFFICE_X + 96} M ${OFFICE_X} 120 H ${OFFICE_X + 88}` }),
    svg("rect", { class: "k-hole", x: OFFICE_X + 14, y: 40, width: 60, height: 52 }),
  );
  const count = svg("text", { class: "k-text k-text--big", x: OFFICE_X + 44, y: 76, "text-anchor": "middle" }, "1");
  const shelfTicket = svg("path", { class: "k-body", d: ticketPath(44, 24), transform: `translate(${OFFICE_X + 44} 150)` });
  stage.append(count, shelfTicket, svg("text", { class: "k-text k-text--muted", x: OFFICE_X + 44, y: 204, "text-anchor": "middle" }, "left"));

  // Lanes with three stops each, and a buyer card that moves along it.
  const lanes = BUYERS.map((buyer) => {
    stage.append(svg("line", { class: "k-soft", x1: 20, y1: buyer.y + 30, x2: 260, y2: buyer.y + 30 }));
    for (const [status, x] of Object.entries(STATION_X)) {
      stage.append(
        svg("line", { class: "k-line", x1: x + 36, y1: buyer.y + 26, x2: x + 36, y2: buyer.y + 34 }),
        svg("text", { class: "k-text k-text--muted", x: x + 36, y: buyer.y + 52, "text-anchor": "middle" }, status),
      );
    }
    const held = svg("path", { class: "k-body", d: ticketPath(24, 14), transform: "translate(60 -12)", "data-hidden": "true" });
    const card = svg(
      "g",
      { transform: `translate(${STATION_X.browsing} ${buyer.y - 20})` },
      svg("rect", { class: "k-body", width: 72, height: 40 }),
      svg("text", { class: "k-text", x: 36, y: 25, "text-anchor": "middle" }, buyer.name),
      held,
    );
    stage.append(card);
    return { ...buyer, card, held };
  });

  frame.primary("Replay the race", LAST_TICKET_RACE);
  for (const buyer of BUYERS) {
    const group = frame.chrome.group(buyer.name);
    frame.action(`${buyer.name}Checks`, "Check stock", group);
    frame.action(`${buyer.name}Buys`, "Buy", group);
  }
  frame.reset();

  const springs = createSpringSet((get) => {
    for (const lane of lanes) lane.card.setAttribute("transform", `translate(${r2(get(`x:${lane.key}`))} ${lane.y - 20})`);
  });

  const render = (): void => {
    frame.sync(ctx);
    const values = frame.values();
    const tickets = intValue(values, "tickets");
    const oversold = tickets < 0;
    count.textContent = Number.isNaN(tickets) ? "?" : String(tickets);
    count.setAttribute("class", oversold ? "k-text k-text--big k-text--bad" : "k-text k-text--big");
    shelfTicket.dataset.hidden = tickets > 0 ? "false" : "true";
    // The second buyer to finish holds a ticket that never existed: red, with the word in the sentence below.
    const done = lanes.filter((lane) => unquote(values[lane.key]) === "done");
    const lastDone = oversold ? (ctx.activeAction?.startsWith("Bob") === true ? "bob" : ctx.activeAction?.startsWith("Alice") === true ? "alice" : done[done.length - 1]?.key) : null;
    for (const lane of lanes) {
      const status = unquote(values[lane.key]) || "browsing";
      springs.set(`x:${lane.key}`, STATION_X[status] ?? STATION_X.browsing ?? 0);
      lane.held.dataset.hidden = status === "done" ? "false" : "true";
      lane.held.setAttribute("class", oversold && lane.key === lastDone ? "k-bad" : "k-body");
    }
    frame.say(describeLastTicket(values), oversold ? "violated" : null);
  };

  for (const lane of lanes) springs.set(`x:${lane.key}`, STATION_X.browsing ?? 0, true);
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

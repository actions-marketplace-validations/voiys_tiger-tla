/**
 * Chapter 4 — Sets, Functions & Quantifiers (LockService). DOM-free at module
 * scope: the Edge Worker imports this through LEARN_CHAPTERS.
 */
import type { LearnChapterDef } from "../../../contracts.ts";
import { defineSpec, parseFunctionValue, specTla, unquote, type SpecHead, type SpecRow } from "../engine/spec.ts";
import { allStates, cfgChecksInvariant, cfgDisablesDeadlock, checkerSummary, hasCompleteGraph, reachableStates, verdict } from "../engine/verify.ts";

const CLIENT_IDS = ["c1", "c2", "c3"] as const;
const CLIENT_STATUS = new Set(["idle", "waiting", "holding"]);

const r = String.raw;
const CFG = 'CONSTANT Clients = {"c1", "c2", "c3"}\nINIT Init\nNEXT Next\nINVARIANT TypeOK\nINVARIANT MutualExclusion\n';

const head = (id: string, title: string, summary: string): SpecHead => ({
  id,
  moduleName: "LockService",
  title,
  summary,
  cfg: CFG,
  checkOptions: { deadlock: true },
});

const rows = (fixed: boolean): ReadonlyArray<SpecRow> => [
  ["header", r`---- MODULE LockService ----`, r`This file is called LockService.`],
  ["constant", r`CONSTANT Clients`, r`Clients is a set of names. The config file fills it in.`, { vars: ["Clients"] }],
  ["variables", r`VARIABLES status, holder`, r`Two things can change: status and holder.`, { vars: ["status", "holder"] }],
  ["blank", "", ""],
  ["init", r`Init ==`, r`At the start:`, { action: "Init" }],
  ["init", r`  /\ status = [c \in Clients |-> "idle"]`, r`  status is idle for every client in Clients.`, { action: "Init", vars: ["status"] }],
  ["init", r`  /\ holder = "none"`, r`  holder is "none": nobody has the lock.`, { action: "Init", vars: ["holder"] }],
  ["blank", "", ""],
  ["action_header", r`Request(c) ==`, r`The step Request, for a client c:`, { action: "Request" }],
  ["guard", r`  /\ status[c] = "idle"`, r`  c has to be idle.`, { action: "Request", vars: ["status"] }],
  ["update", r`  /\ status' = [status EXCEPT ![c] = "waiting"]`, r`  Afterwards c is waiting. Every other client's status is as it was.`, { action: "Request", vars: ["status"] }],
  ["frame", r`  /\ UNCHANGED holder`, r`  holder stays unchanged.`, { action: "Request", vars: ["holder"] }],
  ["blank", "", ""],
  ["action_header", r`Grant(c) ==`, r`The step Grant, for a client c:`, { action: "Grant" }],
  ["guard", r`  /\ status[c] = "waiting"`, r`  c has to be waiting.`, { action: "Grant", vars: ["status"] }],
  ...(fixed ? ([["guard", r`  /\ holder = "none"`, r`  holder has to be "none".`, { action: "Grant", vars: ["holder"] }]] as const) : []),
  ["update", r`  /\ holder' = c`, r`  Afterwards holder is c.`, { action: "Grant", vars: ["holder"] }],
  ["update", r`  /\ status' = [status EXCEPT ![c] = "holding"]`, r`  Afterwards c is holding. Every other client's status is as it was.`, { action: "Grant", vars: ["status"] }],
  ["blank", "", ""],
  ["action_header", r`Release(c) ==`, r`The step Release, for a client c:`, { action: "Release" }],
  ["guard", r`  /\ status[c] = "holding"`, r`  c has to be holding.`, { action: "Release", vars: ["status"] }],
  ["guard", r`  /\ holder = c`, r`  holder has to be c.`, { action: "Release", vars: ["holder"] }],
  ["update", r`  /\ holder' = "none"`, r`  Afterwards holder is "none".`, { action: "Release", vars: ["holder"] }],
  ["update", r`  /\ status' = [status EXCEPT ![c] = "idle"]`, r`  Afterwards c is idle. Every other client's status is as it was.`, { action: "Release", vars: ["status"] }],
  ["blank", "", ""],
  ["next", r`Next == \E c \in Clients : Request(c) \/ Grant(c) \/ Release(c)`, r`Every step is Request, Grant or Release for some client c in Clients.`],
  ["blank", "", ""],
  ["invariant", r`TypeOK ==`, r`The rule TypeOK says:`, { rule: "TypeOK" }],
  ["invariant", r`  /\ status \in [Clients -> {"idle", "waiting", "holding"}]`, r`  every client's status is idle, waiting or holding.`, { rule: "TypeOK", vars: ["status"] }],
  ["invariant", r`  /\ holder \in Clients \cup {"none"}`, r`  holder is one of the clients, or "none".`, { rule: "TypeOK", vars: ["holder"] }],
  ["blank", "", ""],
  ["invariant", r`MutualExclusion ==`, r`The rule MutualExclusion says:`, { rule: "MutualExclusion" }],
  ["invariant", r`  \A a, b \in Clients : (status[a] = "holding" /\ status[b] = "holding") => a = b`, r`  for every two clients a and b: if both are holding, they are the same client.`, { rule: "MutualExclusion", vars: ["status"] }],
  ["footer", r`====`, r`End of the file.`],
];

const starterSpec = defineSpec(
  head("ch04-lock-service-starter", "LockService.tla", "A server hands out a lock without looking at whether a client already holds it."),
  rows(false),
);

const fixedSpec = defineSpec(
  head("ch04-lock-service-fixed", "LockService.tla (fixed)", "The server hands out the lock only while nobody holds it."),
  rows(true),
);

export const CHAPTER_04: LearnChapterDef = {
  index: 4,
  slug: "04-sets-functions",
  title: "Many of the same thing",
  subtitle: "Write a step once for any client, and a rule once for every pair of clients.",
  description: "Write one step for any client and one rule for every pair, then let the checker find two clients holding the same lock.",
  estimatedMinutes: 18,
  toyName: "A lock handed to two clients at once",
  prerequisites: ["01-states", "02-nondeterminism", "03-invariants"],
  conceptsIntroduced: [
    "CONSTANT is a value the config file fills in",
    "[c \\in Clients |-> \"idle\"] gives every client a value of its own",
    "EXCEPT changes one of those values",
    "\\E means for some",
    "\\A means for every",
  ],
  directAnswerLead:
    "Three clients share one lock, and only one of them should hold it at a time. The server in this example hands the lock out without looking at whether somebody already has it.",
  narrativeSections: [
    {
      heading: "One value for each client",
      paragraphs: [
        "In chapter 2, Alice and Bob each had their own steps, written out twice. Here the clients are a set, so everything is written once.",
        "Line 2, `CONSTANT Clients`, is a name the spec leaves open. The config file fills it in: `Clients = {\"c1\", \"c2\", \"c3\"}`. Those are the limits you set: the checker considers three clients and no more.",
        "`status` holds one value for each client. Line 6 builds it: `[c \\in Clients |-> \"idle\"]` reads \"for each c in Clients, idle\". TLA+ calls this a function. Think of a dict in Python or an object in JavaScript with one key per client. `status[c]` looks up the value for one client.",
        "To change one entry you describe the whole thing after the step. `[status EXCEPT ![c] = \"waiting\"]` is `status` with the entry for `c` replaced and every other entry as it was.",
      ],
      callout: {
        kind: "pitfall",
        text: "You cannot write `status[c]' = \"waiting\"`. The prime goes on the whole variable: `status' = [status EXCEPT ![c] = \"waiting\"]`. Written that way, the line also says what the other clients' entries are after the step: the same as before.",
      },
    },
    {
      heading: "A step with a blank in it",
      paragraphs: [
        "`Request(c)`, `Grant(c)` and `Release(c)` are each written once, with `c` standing for any client.",
        "`Next` fills in the blank. `\\E c \\in Clients` reads \"for some c in Clients\". The checker tries every client for every step.",
      ],
    },
    {
      heading: "A rule about every pair",
      paragraphs: [
        "`MutualExclusion`, on lines 31 and 32, starts with `\\A a, b \\in Clients`: \"for every a and b in Clients\". The rest says that if `a` is holding and `b` is holding, then `a` and `b` are the same client. `=>` reads \"if ... then\".",
        "The pair can be the same client twice, c1 and c1. That is why the rule ends in `a = b` and does not say that two holders never exist.",
        "`TypeOK` uses two more pieces. `[Clients -> {\"idle\", \"waiting\", \"holding\"}]` is every way of giving each client one of those three words. `\\cup` joins two sets into one.",
      ],
    },
    {
      heading: "The bug: nobody looks at holder",
      paragraphs: [
        "Press Check. `MutualExclusion` breaks, and the trace ends with two clients holding the lock.",
        "Read `Grant(c)` on lines 14 to 17. It needs `c` to be waiting and nothing else. It never looks at `holder`. So while one client holds the lock, `Grant` can still happen for another.",
        "After your fix the check passes for three clients, because the config file says three. It tells you nothing about four.",
      ],
      callout: { kind: "tip", text: "Follow the trace one step at a time and watch `holder`. It changes hands while c1 still has the status holding." },
    },
  ],
  prediction: {
    prompt: "c1 is holding the lock and c2 is waiting. `Grant` happens for c2. What does the state look like afterwards?",
    options: [
      { id: "a", label: "c1 goes back to idle and c2 holds the lock.", correct: false, explanation: "`Grant` changes one entry of `status`, the one for the client it is given. `EXCEPT` leaves the entry for c1 as it was, so c1 is still holding." },
      { id: "b", label: "c1 and c2 are both holding.", correct: true, explanation: "`Grant` needs c2 to be waiting and looks at nothing else, so it goes ahead. It changes the entry for c2 and leaves c1 alone. Two clients are holding, and `MutualExclusion` breaks." },
    ],
  },
  starterSpec,
  fixedSpec,
  challenge: {
    goal: "Make it impossible for two clients to hold the lock at the same time. Every client must still be able to get it.",
    hint: "`Grant(c)`, on lines 14 to 17, has one condition. One of the two values in this spec already tells you whether the lock is taken.",
    solutionTla: specTla(fixedSpec),
    solutionCfg: CFG,
    verify: (res, _tla, cfg) => {
      const states = allStates(res).map((state) => {
        const fn = parseFunctionValue(state.status);
        const status = Object.fromEntries(Object.entries(fn).map(([client, value]) => [client, unquote(value)]));
        return { status, holder: unquote(state.holder), holding: Object.keys(status).filter((client) => status[client] === "holding") };
      });
      const init = res.graph?.init_indices ?? [];
      const start = states[init[0] ?? -1];
      const reach = [...reachableStates(res)];
      const wrongClients = states.findIndex((state) => {
        const keys = Object.keys(state.status).sort();
        return keys.length !== CLIENT_IDS.length || CLIENT_IDS.some((client, index) => keys[index] !== client);
      });
      const badType = states.findIndex(
        (state) => !Object.values(state.status).every((value) => CLIENT_STATUS.has(value)) || !(state.holder === "none" || (CLIENT_IDS as ReadonlyArray<string>).includes(state.holder)),
      );
      const twoHolders = states.findIndex((state) => state.holding.length > 1);
      const neverHolds = CLIENT_IDS.filter((client) => !reach.some((index) => states[index]?.status[client] === "holding"));
      return verdict(
        [
          !cfgChecksInvariant(cfg, "TypeOK") && "The config file has to keep the line INVARIANT TypeOK. Without it the checker is not testing that rule.",
          !cfgChecksInvariant(cfg, "MutualExclusion") && "The config file has to keep the line INVARIANT MutualExclusion. Without it the checker is not testing that rule.",
          cfgDisablesDeadlock(cfg) && "Take CHECK_DEADLOCK FALSE out of the config file. It switches off a test this chapter needs.",
          res.status === "invariant" &&
            `${res.violated_name ?? "A rule"} still breaks. Read the last step of the trace and ask what it should have looked at first.`,
          !hasCompleteGraph(res) && checkerSummary(res),
          wrongClients !== -1 && "Keep the three clients c1, c2 and c3.",
          (init.length !== 1 || start === undefined || start.holder !== "none" || CLIENT_IDS.some((client) => start.status[client] !== "idle")) &&
            'Keep the start as it was: every client idle and holder "none".',
          badType !== -1 && `State ${badType + 1} has a value TypeOK does not allow.`,
          twoHolders !== -1 && `In state ${twoHolders + 1}, ${states[twoHolders]?.holding.join(" and ") ?? "two clients"} hold the lock at the same time.`,
          neverHolds.length > 0 && `${neverHolds.join(", ")} can no longer get the lock at all. Every client must still be able to hold it.`,
        ],
        `No two clients hold the lock at the same time in any of the ${reach.length} states the checker reached, and each of the 3 clients can still get it.`,
      );
    },
  },
  relatedPresetIds: ["lease-lock", "ticket-lock", "auto-symmetry-locks"],
  cliBridgeCommand: "ttla -workers auto --auto-symmetry LockService.tla",
};

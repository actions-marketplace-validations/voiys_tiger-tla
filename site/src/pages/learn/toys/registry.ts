/**
 * The client-side toy registry: one entry per chapter, keyed by slug. The
 * studio mounts toys from here (never from `LearnChapterDef.mountToy`), and
 * the state graph takes its node labels and spoken sentences from here.
 *
 * Once chapter data stops importing toy modules (see the Learn rebuild
 * report), only the client bundle reaches this file, so the Worker no longer
 * ships toy code.
 */
import type { LearnChapterSlug, ToyController, ToyMountContext } from "../../../contracts.ts";
import { describeTrafficLight, labelTrafficLight, mountTrafficLightToy } from "./ch01-traffic-light.ts";
import { describeLastTicket, labelLastTicket, mountLastTicketToy } from "./ch02-last-ticket.ts";
import { describeBankVault, labelBankVault, mountBankVaultToy } from "./ch03-bank-vault.ts";
import { describeLockService, labelLockService, mountLockServiceToy } from "./ch04-lock-service.ts";
import { describeDining, labelDining, mountDiningEngineersToy } from "./ch05-dining.ts";
import { describeScheduler, labelScheduler, mountFairSchedulerToy } from "./ch06-scheduler.ts";
import { describeTwoPhase, labelTwoPhase, mountTwoPhaseCommitToy } from "./ch07-two-phase.ts";
import { describeAtm, labelAtm, mountTraceConformanceToy } from "./ch08-conform.ts";

export type StateValues = Readonly<Record<string, string>>;

export interface ToyDef {
  readonly mount: (host: HTMLElement, ctx: ToyMountContext) => ToyController;
  /** One plain sentence for a situation of the chapter's spec (graph node names, the hidden list). */
  readonly describe: (values: StateValues) => string;
  /** A short label drawn on the graph node (a few characters). */
  readonly label: (values: StateValues) => string;
}

export const TOYS: Readonly<Record<LearnChapterSlug, ToyDef>> = {
  "01-states": { mount: mountTrafficLightToy, describe: describeTrafficLight, label: labelTrafficLight },
  "02-nondeterminism": { mount: mountLastTicketToy, describe: describeLastTicket, label: labelLastTicket },
  "03-invariants": { mount: mountBankVaultToy, describe: describeBankVault, label: labelBankVault },
  "04-sets-functions": { mount: mountLockServiceToy, describe: describeLockService, label: labelLockService },
  "05-deadlock": { mount: mountDiningEngineersToy, describe: describeDining, label: labelDining },
  "06-liveness": { mount: mountFairSchedulerToy, describe: describeScheduler, label: labelScheduler },
  "07-protocols": { mount: mountTwoPhaseCommitToy, describe: describeTwoPhase, label: labelTwoPhase },
  "08-closing-the-loop": { mount: mountTraceConformanceToy, describe: describeAtm, label: labelAtm },
};

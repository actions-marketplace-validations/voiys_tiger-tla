---- MODULE Transfer ----
\* Fix: write the intent to a durable journal before touching the accounts.
\* Each ledger records the transfer id in the same local transaction as the
\* balance change, so recovery can finish the job without repeating a step.
EXTENDS Integers
VARIABLES a, b, journal, debited, credited, proc

Init == a = 100 /\ b = 0 /\ journal = "empty" /\ debited = FALSE
        /\ credited = FALSE /\ proc = "up"

Accept ==                        \* INSERT journal(transfer, 'pending') -> 202
  /\ proc = "up" /\ journal = "empty"
  /\ journal' = "pending"
  /\ UNCHANGED <<a, b, debited, credited, proc>>

Debit ==                         \* ledger A: a - 10 and "T1 applied", atomically
  /\ proc = "up" /\ journal = "pending" /\ ~debited
  /\ a' = a - 10 /\ debited' = TRUE
  /\ UNCHANGED <<b, journal, credited, proc>>

Credit ==                        \* ledger B: b + 10 and "T1 applied", atomically
  /\ proc = "up" /\ journal = "pending" /\ debited /\ ~credited
  /\ b' = b + 10 /\ credited' = TRUE
  /\ UNCHANGED <<a, journal, debited, proc>>

Finish ==
  /\ proc = "up" /\ journal = "pending" /\ debited /\ credited
  /\ journal' = "done"
  /\ UNCHANGED <<a, b, debited, credited, proc>>

Crash ==                         \* kill -9, OOM, deploy, power loss
  /\ proc = "up" /\ journal = "pending"
  /\ proc' = "down"
  /\ UNCHANGED <<a, b, journal, debited, credited>>

Restart ==                       \* recovery re-reads the journal; Debit/Credit
  /\ proc = "down"               \* pick up from whatever is not yet marked
  /\ proc' = "up"
  /\ UNCHANGED <<a, b, journal, debited, credited>>

Next == Accept \/ Debit \/ Credit \/ Finish \/ Crash \/ Restart

AtRest == proc = "up" /\ journal \in {"empty", "done"}
MoneyConserved == AtRest => a + b = 100
====

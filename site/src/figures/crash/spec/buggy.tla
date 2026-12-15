---- MODULE Transfer ----
\* Move 10 from account A to account B: two separate writes, with the
\* "what am I doing" state kept only in the process's memory.
EXTENDS Integers
VARIABLES a, b, step, proc

Init == a = 100 /\ b = 0 /\ step = "idle" /\ proc = "up"

Accept ==                        \* POST /transfer -> 202 Accepted
  /\ proc = "up" /\ step = "idle"
  /\ step' = "accepted"
  /\ UNCHANGED <<a, b, proc>>

Debit ==                         \* write 1: UPDATE accounts SET a = a - 10
  /\ proc = "up" /\ step = "accepted"
  /\ a' = a - 10 /\ step' = "debited"
  /\ UNCHANGED <<b, proc>>

Credit ==                        \* write 2: UPDATE accounts SET b = b + 10
  /\ proc = "up" /\ step = "debited"
  /\ b' = b + 10 /\ step' = "done"
  /\ UNCHANGED <<a, proc>>

Crash ==                         \* kill -9, OOM, deploy, power loss
  /\ proc = "up" /\ step \in {"accepted", "debited"}
  /\ proc' = "down"
  /\ UNCHANGED <<a, b, step>>

Restart ==                       \* memory is gone: nothing left to do
  /\ proc = "down"
  /\ proc' = "up" /\ step' = "restarted"
  /\ UNCHANGED <<a, b>>

Next == Accept \/ Debit \/ Credit \/ Crash \/ Restart

AtRest == proc = "up" /\ step \in {"idle", "done", "restarted"}
MoneyConserved == AtRest => a + b = 100
====

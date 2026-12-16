---- MODULE Lease ----
\* A lock server hands out leases. A node checks its lease, then is paused
\* (GC, VM freeze) before its write reaches storage. Storage accepts any write.
EXTENDS Integers, Sequences
CONSTANTS Nodes, LeaseTime, MaxClock
VARIABLES clock, holder, expires, token, mine, pc, storage

Init ==
  /\ clock = 0 /\ holder = "none" /\ expires = 0 /\ token = 0
  /\ mine = [n \in Nodes |-> 0]           \* lease token each node was given
  /\ pc = [n \in Nodes |-> "idle"]
  /\ storage = <<>>                       \* tokens of the writes storage applied

Tick == clock < MaxClock /\ clock' = clock + 1
        /\ UNCHANGED <<holder, expires, token, mine, pc, storage>>

Acquire(n) ==                             \* lock server: lease free or expired
  /\ pc[n] = "idle" /\ (holder = "none" \/ clock >= expires)
  /\ token' = token + 1 /\ holder' = n /\ expires' = clock + LeaseTime
  /\ mine' = [mine EXCEPT ![n] = token + 1]
  /\ pc' = [pc EXCEPT ![n] = "leased"]
  /\ UNCHANGED <<clock, storage>>

CheckLease(n) ==                          \* "my lease is still valid, go"
  /\ pc[n] = "leased" /\ clock < expires /\ holder = n
  /\ pc' = [pc EXCEPT ![n] = "writing"]
  /\ UNCHANGED <<clock, holder, expires, token, mine, storage>>

Write(n) ==                               \* may arrive any time later
  /\ pc[n] = "writing"
  /\ storage' = Append(storage, mine[n])
  /\ pc' = [pc EXCEPT ![n] = "done"]
  /\ UNCHANGED <<clock, holder, expires, token, mine>>

Next == Tick \/ \E n \in Nodes : Acquire(n) \/ CheckLease(n) \/ Write(n)

\* Storage never applies a write from an older lease after a newer one.
NoStaleWrite == \A i \in 1..Len(storage) - 1 : storage[i] <= storage[i + 1]
====

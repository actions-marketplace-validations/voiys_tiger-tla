---- MODULE Lease ----
\* Fix: fencing tokens. Every write carries the lease token, and storage
\* rejects a token lower than the highest one it has already seen.
EXTENDS Integers, Sequences
CONSTANTS Nodes, LeaseTime, MaxClock
VARIABLES clock, holder, expires, token, mine, pc, storage, maxSeen

Init ==
  /\ clock = 0 /\ holder = "none" /\ expires = 0 /\ token = 0
  /\ mine = [n \in Nodes |-> 0]           \* lease token each node was given
  /\ pc = [n \in Nodes |-> "idle"]
  /\ storage = <<>>                       \* tokens of the writes storage applied
  /\ maxSeen = 0                          \* highest token storage has seen

Tick == clock < MaxClock /\ clock' = clock + 1
        /\ UNCHANGED <<holder, expires, token, mine, pc, storage, maxSeen>>

Acquire(n) ==                             \* lock server: lease free or expired
  /\ pc[n] = "idle" /\ (holder = "none" \/ clock >= expires)
  /\ token' = token + 1 /\ holder' = n /\ expires' = clock + LeaseTime
  /\ mine' = [mine EXCEPT ![n] = token + 1]
  /\ pc' = [pc EXCEPT ![n] = "leased"]
  /\ UNCHANGED <<clock, storage, maxSeen>>

CheckLease(n) ==                          \* "my lease is still valid, go"
  /\ pc[n] = "leased" /\ clock < expires /\ holder = n
  /\ pc' = [pc EXCEPT ![n] = "writing"]
  /\ UNCHANGED <<clock, holder, expires, token, mine, storage, maxSeen>>

Write(n) ==                               \* may arrive any time later
  /\ pc[n] = "writing"
  /\ IF mine[n] >= maxSeen                \* storage checks the fencing token
       THEN /\ storage' = Append(storage, mine[n]) /\ maxSeen' = mine[n]
            /\ pc' = [pc EXCEPT ![n] = "done"]
       ELSE /\ pc' = [pc EXCEPT ![n] = "rejected"]
            /\ UNCHANGED <<storage, maxSeen>>
  /\ UNCHANGED <<clock, holder, expires, token, mine>>

Next == Tick \/ \E n \in Nodes : Acquire(n) \/ CheckLease(n) \/ Write(n)

\* Storage never applies a write from an older lease after a newer one.
NoStaleWrite == \A i \in 1..Len(storage) - 1 : storage[i] <= storage[i + 1]

\* Witness (not a safety rule): "storage has not refused a write yet". Checking it
\* makes the checker print the shortest run in which the fencing token does its job.
NoRejectYet == \A n \in Nodes : pc[n] /= "rejected"
====

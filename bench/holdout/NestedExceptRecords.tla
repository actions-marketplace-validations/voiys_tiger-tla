---- MODULE NestedExceptRecords ----
EXTENDS Naturals

CONSTANTS Nodes, MaxGen

VARIABLES state, logCount

vars == <<state, logCount>>

Init ==
    /\ state = [n \in Nodes |-> [slot |-> 0, meta |-> [gen |-> 0, tag |-> "init", dirty |-> FALSE]]]
    /\ logCount = 0

Bump(n) ==
    /\ state[n].meta.gen < MaxGen
    /\ state' = [state EXCEPT
        ![n].slot = @ + 1,
        ![n].meta.gen = @ + 1,
        ![n].meta.tag = IF state[n].meta.dirty THEN "sync" ELSE "dirty",
        ![n].meta.dirty = ~@]
    /\ logCount' = logCount + 1

Flush(n) ==
    /\ state[n].meta.dirty
    /\ state' = [state EXCEPT
        ![n].meta.dirty = FALSE,
        ![n].meta.tag = "clean"]
    /\ UNCHANGED logCount

CopyFrom(a, b) ==
    /\ a # b
    /\ state[a].meta.gen > state[b].meta.gen
    /\ state' = [state EXCEPT
        ![b].slot = state[a].slot,
        ![b].meta.gen = state[a].meta.gen,
        ![b].meta.tag = "copied",
        ![b].meta.dirty = FALSE]
    /\ UNCHANGED logCount

Next ==
    \/ \E n \in Nodes : Bump(n) \/ Flush(n)
    \/ \E a \in Nodes, b \in Nodes : CopyFrom(a, b)
    \/ UNCHANGED vars

SlotMatchesGen == \A n \in Nodes : state[n].slot = state[n].meta.gen
CountBound == logCount <= 9
====

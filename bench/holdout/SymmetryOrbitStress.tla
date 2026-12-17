---- MODULE SymmetryOrbitStress ----
EXTENDS Naturals, TLC, FiniteSets

CONSTANTS Nodes, Vals

VARIABLES reg, msgs, decided

vars == <<reg, msgs, decided>>

Sym == Permutations(Nodes) \cup Permutations(Vals)

Init ==
    /\ reg = [n \in Nodes |-> "none"]
    /\ msgs = {}
    /\ decided = {}

Propose(n, v) ==
    /\ Cardinality(msgs) < 5
    /\ reg[n] # v
    /\ reg' = [reg EXCEPT ![n] = v]
    /\ msgs' = msgs \cup {[src |-> n, val |-> v]}
    /\ UNCHANGED decided

Adopt(n, m) ==
    /\ m \in msgs
    /\ reg[n] # m.val
    /\ reg' = [reg EXCEPT ![n] = m.val]
    /\ UNCHANGED <<msgs, decided>>

Decide(n) ==
    /\ reg[n] # "none"
    /\ Cardinality(decided) < 2
    /\ decided' = decided \cup {reg[n]}
    /\ UNCHANGED <<reg, msgs>>

Next ==
    \/ \E n \in Nodes, v \in Vals : Propose(n, v)
    \/ \E n \in Nodes, m \in msgs : Adopt(n, m)
    \/ \E n \in Nodes : Decide(n)
    \/ UNCHANGED vars

DecidedInMsgs == \A v \in decided : \E m \in msgs : m.val = v
====

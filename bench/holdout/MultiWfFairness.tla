---- MODULE MultiWfFairness ----
EXTENDS Naturals

CONSTANTS Procs, UseStrongFair

VARIABLES req, grant, served, turn

vars == <<req, grant, served, turn>>

Init ==
    /\ req = [p \in Procs |-> FALSE]
    /\ grant = "none"
    /\ served = [p \in Procs |-> FALSE]
    /\ turn = 0

Request(p) ==
    /\ ~req[p]
    /\ req' = [req EXCEPT ![p] = TRUE]
    /\ UNCHANGED <<grant, served, turn>>

Grant(p) ==
    /\ req[p]
    /\ grant = "none"
    /\ grant' = p
    /\ UNCHANGED <<req, served, turn>>

Complete(p) ==
    /\ grant = p
    /\ req' = [req EXCEPT ![p] = FALSE]
    /\ grant' = "none"
    /\ served' = [served EXCEPT ![p] = TRUE]
    /\ turn' = (turn + 1) % 3

Noise ==
    /\ grant = "none"
    /\ turn' = (turn + 1) % 3
    /\ UNCHANGED <<req, grant, served>>

Next ==
    \/ \E p \in Procs : Request(p) \/ Grant(p) \/ Complete(p)
    \/ Noise

Fairness ==
    /\ \A p \in Procs : WF_vars(Complete(p))
    /\ \A p \in Procs : IF UseStrongFair THEN SF_vars(Grant(p)) ELSE WF_vars(Grant(p))

Spec == Init /\ [][Next]_vars /\ Fairness

EventuallyGranted == \A p \in Procs : req[p] ~> (grant = p)
EventuallyCleared == \A p \in Procs : (grant = p) ~> ~req[p]
====

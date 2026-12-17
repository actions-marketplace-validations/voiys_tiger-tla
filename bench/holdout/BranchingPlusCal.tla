---- MODULE BranchingPlusCal ----
EXTENDS Naturals

CONSTANTS Procs

VARIABLES pc, lock, ver, localVer, commits

vars == <<pc, lock, ver, localVer, commits>>

MaxCommits == 4

Init ==
    /\ pc = [p \in Procs |-> "idle"]
    /\ lock = "free"
    /\ ver = 0
    /\ localVer = [p \in Procs |-> 0]
    /\ commits = 0

Claim(p) ==
    /\ pc[p] = "idle"
    /\ commits < MaxCommits
    /\ pc' = [pc EXCEPT ![p] = "claim"]
    /\ localVer' = [localVer EXCEPT ![p] = ver]
    /\ UNCHANGED <<lock, ver, commits>>

Acquire(p) ==
    /\ pc[p] = "claim"
    /\ lock = "free"
    /\ lock' = p
    /\ pc' = [pc EXCEPT ![p] = "work"]
    /\ UNCHANGED <<ver, localVer, commits>>

Work(p) ==
    /\ pc[p] = "work"
    /\ IF localVer[p] = ver
       THEN pc' = [pc EXCEPT ![p] = "commit"]
       ELSE pc' = [pc EXCEPT ![p] = "abort"]
    /\ UNCHANGED <<lock, ver, localVer, commits>>

Commit(p) ==
    /\ pc[p] = "commit"
    /\ lock = p
    /\ lock' = "free"
    /\ ver' = ver + 1
    /\ commits' = commits + 1
    /\ pc' = [pc EXCEPT ![p] = "idle"]
    /\ UNCHANGED localVer

Abort(p) ==
    /\ pc[p] = "abort"
    /\ lock = p
    /\ lock' = "free"
    /\ pc' = [pc EXCEPT ![p] = "idle"]
    /\ UNCHANGED <<ver, localVer, commits>>

Next ==
    \/ \E p \in Procs : Claim(p) \/ Acquire(p) \/ Work(p) \/ Commit(p) \/ Abort(p)
    \/ UNCHANGED vars

MutualExclusion ==
    \A p \in Procs, q \in Procs :
        (p # q /\ pc[p] \in {"work", "commit", "abort"}) => pc[q] \notin {"work", "commit", "abort"}

VerMatchesCommits == ver = commits
====

---- MODULE SparseDomainMap ----
EXTENDS Naturals, FiniteSets

CONSTANTS SparseKeys, MaxVal

VARIABLES tbl, ver

vars == <<tbl, ver>>

Init ==
    /\ tbl = [k \in {} |-> 0]
    /\ ver = 0

Insert(k, v) ==
    /\ k \notin DOMAIN tbl
    /\ tbl' = [x \in DOMAIN tbl \cup {k} |-> IF x = k THEN v ELSE tbl[x]]
    /\ ver' = ver + 1

Update(k) ==
    /\ k \in DOMAIN tbl
    /\ tbl[k] < MaxVal
    /\ tbl' = [tbl EXCEPT ![k] = @ + 1]
    /\ ver' = ver + 1

Delete(k) ==
    /\ k \in DOMAIN tbl
    /\ tbl' = [x \in DOMAIN tbl \ {k} |-> tbl[x]]
    /\ ver' = ver + 1

Next ==
    \/ ver < 10 /\ \E k \in SparseKeys, v \in 1..MaxVal : Insert(k, v)
    \/ ver < 10 /\ \E k \in SparseKeys : Update(k) \/ Delete(k)
    \/ UNCHANGED vars

DomainValid == DOMAIN tbl \subseteq SparseKeys
ValuesValid == \A k \in DOMAIN tbl : tbl[k] \in 1..MaxVal
====

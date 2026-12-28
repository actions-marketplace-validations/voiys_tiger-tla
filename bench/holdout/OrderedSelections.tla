---- MODULE OrderedSelections ----
EXTENDS Integers, FiniteSets

VARIABLE row
Keys == 1..3
Rows == {r \in [Keys -> 1..8] : \A k \in Keys : r[k] <= k + 1}
Accept(r) == r[1] + r[2] + r[3] = 6

ASSUME Cardinality(Rows) = 24
ASSUME Cardinality({r \in Rows : Accept(r)}) = 6
ASSUME Cardinality({p \in [a: 1..7, b: 0..5] : p.a + p.b \in 1..5}) = 15
ASSUME \A x \in -13..13 : \E c \in [Keys -> -1..1] : c[1]*1 + c[2]*3 + c[3]*9 = x

Init == row \in Rows /\ Accept(row)
Next == UNCHANGED row
====

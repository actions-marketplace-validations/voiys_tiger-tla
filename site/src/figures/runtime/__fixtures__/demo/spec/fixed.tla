---- MODULE Demo ----
\* Fixture, fixed: the guard stops at the limit.
EXTENDS Naturals
VARIABLES count, lamp
vars == <<count, lamp>>

Init == count = 0 /\ lamp = "off"

Push == /\ count < 1
        /\ count' = count + 1
        /\ lamp' = "off"

Next == Push

UnderLimit == count < 2

\* Witness goal: "not yet full". Checking it as an invariant makes the checker print the path to full.
NotFull == count < 1
====

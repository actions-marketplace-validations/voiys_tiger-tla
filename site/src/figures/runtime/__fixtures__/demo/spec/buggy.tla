---- MODULE Demo ----
\* Fixture: a counter that two pushes can take past its limit. Not a real figure.
EXTENDS Naturals
VARIABLES count, lamp
vars == <<count, lamp>>

Init == count = 0 /\ lamp = "off"

Push == /\ count < 2
        /\ count' = count + 1
        /\ lamp' = IF count + 1 >= 2 THEN "on" ELSE "off"

Next == Push

UnderLimit == count < 2
====

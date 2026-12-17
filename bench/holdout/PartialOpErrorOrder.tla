---- MODULE PartialOpErrorOrder ----
EXTENDS Naturals, Sequences

CONSTANTS SafeOrder

VARIABLES x, seq, acc

vars == <<x, seq, acc>>

Init ==
    /\ x = 0
    /\ seq = <<>>
    /\ acc = 0

Push(v) ==
    /\ Len(seq) < 4
    /\ acc + v <= 12
    /\ x' = v
    /\ seq' = Append(seq, v)
    /\ acc' = acc + v

SafeStep ==
    /\ LET d == x
           nonEmpty == Len(seq) > 0
       IN /\ d # 0
          /\ (12 \div d) > 0
          /\ nonEmpty
          /\ Head(seq) \in 0..4
    /\ x' = (x + 1) % 5
    /\ seq' = Tail(seq)
    /\ acc' = acc

BuggyStep ==
    /\ (12 \div x) > 0
    /\ x # 0
    /\ UNCHANGED vars

Reset ==
    /\ x = 0
    /\ seq = <<>>
    /\ acc < 12
    /\ x' = 1
    /\ seq' = <<1>>
    /\ acc' = acc + 1

Next ==
    \/ \E v \in 0..4 : Push(v)
    \/ SafeStep
    \/ Reset
    \/ (~SafeOrder /\ BuggyStep)
    \/ UNCHANGED vars

GuardedInv ==
    /\ (x = 0 \/ (12 \div x) >= 2)
    /\ (Len(seq) = 0 \/ Head(seq) <= 4)
====

---- MODULE BoundedSymHistory ----
EXTENDS Naturals, Sequences, TLC
CONSTANT Nodes
VARIABLE h
Sym == Permutations(Nodes)
Init == h = <<>>
Next == \E n \in Nodes : h' = Append(h, n)
Bound == Len(h) <= 3
Safe == Len(h) <= 3
Step == [][Len(h') <= 3]_h
====

---- MODULE BoundedRelay ----
EXTENDS Naturals, Sequences
VARIABLES inbox, sent

Init == inbox = <<>> /\ sent = <<>>
Offer == /\ Len(inbox) < 3
         /\ \E n \in 1..3 : inbox' = Append(inbox, n)
         /\ UNCHANGED sent
Forward == /\ inbox /= <<>>
           /\ sent' = Append(sent, Head(inbox))
           /\ inbox' = Tail(inbox)
Next == Offer \/ Forward
Limit == Len(sent) <= 3
TypeOK == inbox \in Seq(1..3) /\ Len(inbox) <= 3 /\ sent \in Seq(1..3)
====

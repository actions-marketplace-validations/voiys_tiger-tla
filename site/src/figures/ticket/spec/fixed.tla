---- MODULE LastTicket ----
EXTENDS Integers
\* Two people try to buy the last concert ticket at the same time.
VARIABLES tickets, alice, bob

Init == tickets = 1 /\ alice = "browsing" /\ bob = "browsing"

AliceChecks ==
  /\ alice = "browsing"
  /\ tickets > 0
  /\ alice' = "buying"
  /\ UNCHANGED <<tickets, bob>>

AliceBuys ==
  /\ alice = "buying"
  /\ tickets > 0
  /\ tickets' = tickets - 1
  /\ alice' = "done"
  /\ UNCHANGED bob

BobChecks ==
  /\ bob = "browsing"
  /\ tickets > 0
  /\ bob' = "buying"
  /\ UNCHANGED <<tickets, alice>>

BobBuys ==
  /\ bob = "buying"
  /\ tickets > 0
  /\ tickets' = tickets - 1
  /\ bob' = "done"
  /\ UNCHANGED alice

Next == AliceChecks \/ AliceBuys \/ BobChecks \/ BobBuys

NeverOversold == tickets >= 0
====
---- MODULE Retry ----
\* A client pays once. If no reply comes back in time it retries.
\* The payment server charges for every request it receives.
EXTENDS Integers
CONSTANT MaxAttempts
VARIABLES client, attempts, net, charges

Init ==
  /\ client = "idle" /\ attempts = 0
  /\ net = {}                    \* messages in flight
  /\ charges = 0

Send ==                          \* POST /pay   (first try or a retry)
  /\ client = "idle" /\ attempts < MaxAttempts
  /\ attempts' = attempts + 1
  /\ net' = net \cup {[type |-> "pay", try |-> attempts + 1]}
  /\ client' = "waiting"
  /\ UNCHANGED charges

ServerCharges(t) ==             \* server handles request number t
  /\ LET m == [type |-> "pay", try |-> t] IN
     /\ m \in net
     /\ charges' = charges + 1
     /\ net' = (net \ {m}) \cup {[type |-> "ok", try |-> t]}
  /\ UNCHANGED <<client, attempts>>

Timeout ==                       \* slow and dead look the same to the client
  /\ client = "waiting"
  /\ client' = "idle"
  /\ UNCHANGED <<attempts, net, charges>>

GetReply(t) ==                  \* reply to request t reaches the client
  /\ [type |-> "ok", try |-> t] \in net /\ client = "waiting"
  /\ client' = "paid"
  /\ net' = net \ {[type |-> "ok", try |-> t]}
  /\ UNCHANGED <<attempts, charges>>

Next == Send \/ Timeout \/ \E t \in 1..MaxAttempts : ServerCharges(t) \/ GetReply(t)

ChargedAtMostOnce == charges <= 1
====

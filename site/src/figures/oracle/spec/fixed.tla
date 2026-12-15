---- MODULE RetryWithKey ----
\* Fix: every attempt carries the same Idempotency-Key. The server stores the
\* keys it has charged and answers a repeat with the saved result instead.
EXTENDS Integers
CONSTANT MaxAttempts
VARIABLES client, attempts, net, charges, seenKeys

Init ==
  /\ client = "idle" /\ attempts = 0
  /\ net = {}                    \* messages in flight
  /\ charges = 0
  /\ seenKeys = {}               \* server's idempotency-key table

Send ==                          \* POST /pay, Idempotency-Key: k1 on every try
  /\ client = "idle" /\ attempts < MaxAttempts
  /\ attempts' = attempts + 1
  /\ net' = net \cup {[type |-> "pay", try |-> attempts + 1, key |-> "k1"]}
  /\ client' = "waiting"
  /\ UNCHANGED <<charges, seenKeys>>

ServerCharges(t) ==             \* server handles request number t
  /\ LET m == [type |-> "pay", try |-> t, key |-> "k1"] IN
     /\ m \in net
     /\ charges' = IF m.key \in seenKeys THEN charges ELSE charges + 1
     /\ seenKeys' = seenKeys \cup {m.key}
     /\ net' = (net \ {m}) \cup {[type |-> "ok", try |-> t, key |-> m.key]}
  /\ UNCHANGED <<client, attempts>>

Timeout ==                       \* slow and dead look the same to the client
  /\ client = "waiting"
  /\ client' = "idle"
  /\ UNCHANGED <<attempts, net, charges, seenKeys>>

GetReply(t) ==                  \* reply to request t reaches the client
  /\ [type |-> "ok", try |-> t, key |-> "k1"] \in net /\ client = "waiting"
  /\ client' = "paid"
  /\ net' = net \ {[type |-> "ok", try |-> t, key |-> "k1"]}
  /\ UNCHANGED <<attempts, charges, seenKeys>>

Next == Send \/ Timeout \/ \E t \in 1..MaxAttempts : ServerCharges(t) \/ GetReply(t)

ChargedAtMostOnce == charges <= 1
====

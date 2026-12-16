---- MODULE Oversell ----
\* Checkout reads the stock into app memory, then writes back
\* "what I read minus one" and charges the card.
EXTENDS Integers, FiniteSets
CONSTANTS Buyers, InitialStock
VARIABLES stock, step, seen, charged

Init ==
  /\ stock = InitialStock
  /\ step = [b \in Buyers |-> "browsing"]
  /\ seen = [b \in Buyers |-> 0]
  /\ charged = {}

ReadStock(b) ==                 \* SELECT stock FROM items
  /\ step[b] = "browsing"
  /\ seen' = [seen EXCEPT ![b] = stock]
  /\ step' = [step EXCEPT ![b] = "read"]
  /\ UNCHANGED <<stock, charged>>

Checkout(b) ==                  \* UPDATE items SET stock = :seen - 1; charge card
  /\ step[b] = "read"
  /\ seen[b] > 0
  /\ stock' = seen[b] - 1
  /\ charged' = charged \cup {b}
  /\ step' = [step EXCEPT ![b] = "paid"]
  /\ UNCHANGED seen

SoldOut(b) ==
  /\ step[b] = "read"
  /\ seen[b] = 0
  /\ step' = [step EXCEPT ![b] = "sold out"]
  /\ UNCHANGED <<stock, seen, charged>>

Next == \E b \in Buyers : ReadStock(b) \/ Checkout(b) \/ SoldOut(b)

NoOversell == Cardinality(charged) <= InitialStock
====

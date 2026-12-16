---- MODULE Oversell ----
\* Fix: the decrement is one conditional UPDATE that re-checks the live row,
\* so the value read earlier is only used for display.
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

Checkout(b) ==                  \* UPDATE items SET stock = stock - 1 WHERE stock > 0
  /\ step[b] = "read"
  /\ stock > 0                  \* the WHERE clause sees the live row
  /\ stock' = stock - 1
  /\ charged' = charged \cup {b}
  /\ step' = [step EXCEPT ![b] = "paid"]
  /\ UNCHANGED seen

SoldOut(b) ==                   \* the UPDATE matched 0 rows: no charge
  /\ step[b] = "read"
  /\ stock = 0
  /\ step' = [step EXCEPT ![b] = "sold out"]
  /\ UNCHANGED <<stock, seen, charged>>

Next == \E b \in Buyers : ReadStock(b) \/ Checkout(b) \/ SoldOut(b)

NoOversell == Cardinality(charged) <= InitialStock

\* Witness (not a safety rule): "nobody who saw stock left has been turned away yet".
\* Checking it makes the checker print the race ending in a refusal instead of a charge.
NoLateRefusalYet == \A b \in Buyers : ~(step[b] = "sold out" /\ seen[b] > 0)
====

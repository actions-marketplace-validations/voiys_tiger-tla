---- MODULE LeaseRaftCas ----
EXTENDS Naturals, FiniteSets

CONSTANTS Workers, Keys

VARIABLES owner, epoch, storeVal, storeEpoch, wState, wEpoch, wKey, effects

vars == <<owner, epoch, storeVal, storeEpoch, wState, wEpoch, wKey, effects>>

MaxEpoch == 4

TypeOK ==
    /\ owner \in Workers \cup {"none"}
    /\ epoch \in 0..MaxEpoch
    /\ storeVal \in [Keys -> 0..MaxEpoch]
    /\ storeEpoch \in [Keys -> 0..MaxEpoch]
    /\ wState \in [Workers -> {"idle", "leased", "writing", "done"}]
    /\ wEpoch \in [Workers -> 0..MaxEpoch]
    /\ wKey \in [Workers -> Keys]
    /\ effects \in [Keys -> 0..MaxEpoch]

Init ==
    /\ owner = "none"
    /\ epoch = 0
    /\ storeVal = [k \in Keys |-> 0]
    /\ storeEpoch = [k \in Keys |-> 0]
    /\ wState = [w \in Workers |-> "idle"]
    /\ wEpoch = [w \in Workers |-> 0]
    /\ wKey = [w \in Workers |-> CHOOSE k \in Keys : TRUE]
    /\ effects = [k \in Keys |-> 0]

AcquireLease(w, k) ==
    /\ wState[w] = "idle"
    /\ owner = "none"
    /\ epoch < MaxEpoch
    /\ owner' = w
    /\ epoch' = epoch + 1
    /\ wState' = [wState EXCEPT ![w] = "leased"]
    /\ wEpoch' = [wEpoch EXCEPT ![w] = epoch + 1]
    /\ wKey' = [wKey EXCEPT ![w] = k]
    /\ UNCHANGED <<storeVal, storeEpoch, effects>>

ExpireLease ==
    /\ owner # "none"
    /\ owner' = "none"
    /\ UNCHANGED <<epoch, storeVal, storeEpoch, wState, wEpoch, wKey, effects>>

PrepareWrite(w) ==
    /\ wState[w] = "leased"
    /\ wState' = [wState EXCEPT ![w] = "writing"]
    /\ UNCHANGED <<owner, epoch, storeVal, storeEpoch, wEpoch, wKey, effects>>

CommitCas(w) ==
    /\ wState[w] = "writing"
    /\ LET k == wKey[w]
           e == wEpoch[w]
       IN IF e > storeEpoch[k]
          THEN /\ storeVal' = [storeVal EXCEPT ![k] = e]
               /\ storeEpoch' = [storeEpoch EXCEPT ![k] = e]
               /\ effects' = [effects EXCEPT ![k] = @ + 1]
               /\ wState' = [wState EXCEPT ![w] = "done"]
               /\ UNCHANGED <<owner, epoch, wEpoch, wKey>>
          ELSE /\ wState' = [wState EXCEPT ![w] = "idle"]
               /\ UNCHANGED <<owner, epoch, storeVal, storeEpoch, wEpoch, wKey, effects>>

RetryReset(w) ==
    /\ wState[w] = "done"
    /\ wState' = [wState EXCEPT ![w] = "idle"]
    /\ UNCHANGED <<owner, epoch, storeVal, storeEpoch, wEpoch, wKey, effects>>

Next ==
    \/ ExpireLease
    \/ \E w \in Workers, k \in Keys : AcquireLease(w, k)
    \/ \E w \in Workers : PrepareWrite(w) \/ CommitCas(w) \/ RetryReset(w)
    \/ UNCHANGED vars

FencingMonotonic == \A k \in Keys : storeVal[k] = storeEpoch[k]
EffectsBounded == \A k \in Keys : effects[k] <= epoch
====

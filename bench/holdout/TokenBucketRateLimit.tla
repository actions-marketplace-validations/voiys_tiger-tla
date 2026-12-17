---- MODULE TokenBucketRateLimit ----
EXTENDS Naturals

CONSTANTS Capacity, RefillStep, MaxTime, CostSet

VARIABLES tokens, lastTs, now, accepted, rejected

vars == <<tokens, lastTs, now, accepted, rejected>>

Min(a, b) == IF a < b THEN a ELSE b

Init ==
    /\ tokens = Capacity
    /\ lastTs = 100000
    /\ now = 100000
    /\ accepted = 0
    /\ rejected = 0

Tick ==
    /\ now < MaxTime
    /\ LET nextNow == now + 1000
           delta == (nextNow - lastTs) \div 1000
           refilled == Min(Capacity, tokens + delta * RefillStep)
       IN /\ now' = nextNow
          /\ lastTs' = nextNow
          /\ tokens' = refilled
          /\ UNCHANGED <<accepted, rejected>>

Request(c) ==
    /\ accepted + rejected < 20
    /\ IF tokens >= c
       THEN /\ tokens' = tokens - c
            /\ accepted' = accepted + 1
            /\ UNCHANGED <<lastTs, now, rejected>>
       ELSE /\ rejected' = rejected + 1
            /\ UNCHANGED <<tokens, lastTs, now, accepted>>

Next ==
    \/ Tick
    \/ \E c \in CostSet : Request(c)
    \/ UNCHANGED vars

TypeOK ==
    /\ tokens \in 0..Capacity
    /\ lastTs \in 100000..MaxTime
    /\ now \in 100000..MaxTime
    /\ lastTs <= now
    /\ accepted \in 0..20
    /\ rejected \in 0..20

BucketBounded == tokens <= Capacity
TotalBounded == accepted + rejected <= 20
====

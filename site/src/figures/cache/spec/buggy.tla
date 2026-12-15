---- MODULE CacheAside ----
\* Cache-aside: a reader fills the cache on a miss; a writer updates the
\* database and then deletes the cache key.
EXTENDS Integers
VARIABLES db, cache, reader, readVal, writer

Init == db = "$10" /\ cache = "empty" /\ reader = "idle" /\ readVal = "none"
        /\ writer = "idle"

ReaderMiss ==                    \* GET price -> miss
  /\ reader = "idle" /\ cache = "empty"
  /\ reader' = "missed"
  /\ UNCHANGED <<db, cache, readVal, writer>>

ReaderReadsDb ==                 \* SELECT price -> $10 (then the reader stalls)
  /\ reader = "missed"
  /\ readVal' = db /\ reader' = "loaded"
  /\ UNCHANGED <<db, cache, writer>>

WriterUpdatesDb ==               \* UPDATE price = 2
  /\ writer = "idle" /\ db = "$10"
  /\ db' = "$20" /\ writer' = "updated"
  /\ UNCHANGED <<cache, reader, readVal>>

WriterDeletesKey ==              \* DEL price
  /\ writer = "updated"
  /\ cache' = "empty" /\ writer' = "done"
  /\ UNCHANGED <<db, reader, readVal>>

ReaderFills ==                   \* SET price = what I read
  /\ reader = "loaded"
  /\ cache' = readVal /\ reader' = "done"
  /\ UNCHANGED <<db, readVal, writer>>

Next == ReaderMiss \/ ReaderReadsDb \/ WriterUpdatesDb \/ WriterDeletesKey
        \/ ReaderFills

Quiet == reader \in {"idle", "done"} /\ writer \in {"idle", "done"}
\* Once everyone is finished, the cache is empty or matches the database.
CacheNotStale == Quiet => cache \in {"empty", db}
====

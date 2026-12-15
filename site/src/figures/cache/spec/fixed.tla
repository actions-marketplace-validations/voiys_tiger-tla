---- MODULE CacheAside ----
\* Fix: leases (as in Facebook's memcache). A miss hands the reader a lease
\* token; DEL invalidates outstanding leases; a fill is only accepted with a
\* lease that is still valid.
EXTENDS Integers
VARIABLES db, cache, reader, readVal, writer, lease, held

Init == db = "$10" /\ cache = "empty" /\ reader = "idle" /\ readVal = "none"
        /\ writer = "idle" /\ lease = 0 /\ held = 0

ReaderMiss ==                    \* GET price -> miss, lease token issued
  /\ reader = "idle" /\ cache = "empty"
  /\ reader' = "missed" /\ lease' = lease + 1 /\ held' = lease + 1
  /\ UNCHANGED <<db, cache, readVal, writer>>

ReaderReadsDb ==                 \* SELECT price -> $10 (then the reader stalls)
  /\ reader = "missed"
  /\ readVal' = db /\ reader' = "loaded"
  /\ UNCHANGED <<db, cache, writer, lease, held>>

WriterUpdatesDb ==               \* UPDATE price = 2
  /\ writer = "idle" /\ db = "$10"
  /\ db' = "$20" /\ writer' = "updated"
  /\ UNCHANGED <<cache, reader, readVal, lease, held>>

WriterDeletesKey ==              \* DEL price: also voids every lease
  /\ writer = "updated"
  /\ cache' = "empty" /\ writer' = "done" /\ lease' = lease + 1
  /\ UNCHANGED <<db, reader, readVal, held>>

ReaderFills ==                   \* SET price = what I read, with my lease
  /\ reader = "loaded"
  /\ cache' = IF held = lease THEN readVal ELSE cache
  /\ reader' = "done"
  /\ UNCHANGED <<db, readVal, writer, lease, held>>

Next == ReaderMiss \/ ReaderReadsDb \/ WriterUpdatesDb \/ WriterDeletesKey
        \/ ReaderFills

Quiet == reader \in {"idle", "done"} /\ writer \in {"idle", "done"}
\* Once everyone is finished, the cache is empty or matches the database.
CacheNotStale == Quiet => cache \in {"empty", db}
====

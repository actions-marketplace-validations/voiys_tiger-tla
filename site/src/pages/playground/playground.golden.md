One item left, two shoppers, and both get charged.

- Check for deadlock
   Report a state where no step can run.
- Symbolic mode
   Check with a solver instead of listing every state. It can prove a rule holds at every depth.
- Use symmetry
   Count states that differ only by swapping interchangeable values once.

Oversell.tla

`---- MODULE Oversell ----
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

ReadStock(b) == \* SELECT stock FROM items
 /\ step[b] = "browsing"
 /\ seen' = [seen EXCEPT ![b] = stock]
 /\ step' = [step EXCEPT ![b] = "read"]
 /\ UNCHANGED <<stock, charged>>

Checkout(b) == \* UPDATE items SET stock = :seen - 1; charge card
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
====`

Oversell.cfg

`CONSTANTS
 Buyers = {alice, bob}
 InitialStock = 1
INIT Init
NEXT Next
INVARIANT NoOversell
CHECK_DEADLOCK FALSE`

In the editor, Tab indents. Press Escape, then Tab, to move on.

## Result

LOADING

The checker is loading (it is downloaded once). Press Check now and it runs as soon as the checker is in.

The checker runs in this page and needs JavaScript. Turn it on to edit and check this spec.

## State graph

Every state the checker finds is drawn here.

## Start here

- [Sold twice](https://tiger-tla.dev/playground?preset=oversell): One item left, two shoppers, and both get charged.
- [Double charge](https://tiger-tla.dev/playground?preset=retry): The app didn't get a reply, so it tried again. The payment went through twice.
- [Stale price](https://tiger-tla.dev/playground?preset=cache): The price is now $20. The shop still shows $10, because a slow request put the old price back.
- [Lost transfer](https://tiger-tla.dev/playground?preset=crash): The app takes 10 from Alice's balance and crashes before adding it to Bob's. When it restarts, the money is missing.
- [Late save](https://tiger-tla.dev/playground?preset=lease): Two servers take turns saving. One freezes, its turn runs out, and its old save lands on top of a newer one.

## 54 more examples

### Everyday machines

| Example | Flags | What it shows |
|---|---|---|
| [Light switch](https://tiger-tla.dev/playground?preset=light-switch) | deadlock check | The smallest possible state machine: two states, two transitions. Click the circles to walk the graph. |
| [Subway turnstile](https://tiger-tla.dev/playground?preset=turnstile) | deadlock check | Insert a coin to unlock, push through to lock again. A clean 2-step cycle with a coin counter. |
| [Traffic light intersection](https://tiger-tla.dev/playground?preset=traffic-light) | deadlock check | Two crossing lights take turns so both directions are never green at the same time. |
| [Door lock with PIN](https://tiger-tla.dev/playground?preset=pin-lock) | deadlock check | Three wrong tries lock the keypad. Click around the branching tree to see every path. |
| [Vending machine](https://tiger-tla.dev/playground?preset=vending-machine) | deadlock check | Insert $1 or $2 coins, buy a $2 snack, or refund. Every path keeps the balance non-negative. |
| [Undo / redo history](https://tiger-tla.dev/playground?preset=undo-redo) | deadlock check | Typing clears the redo stack; undo and redo move back and forth along reversible edges. |
| [Room thermostat](https://tiger-tla.dev/playground?preset=thermostat) | deadlock check | Heater turns on below 68 and off above 71, creating a steady band without rapid flipping. |
| [Online order flow](https://tiger-tla.dev/playground?preset=order-status) | deadlock check | Orders move from cart to paid, shipped, and delivered — never jumping from unpaid to shipped. |

### Deceivingly simple bugs

| Example | Flags | What it shows |
|---|---|---|
| [Two buyers, one last ticket](https://tiger-tla.dev/playground?preset=last-ticket) | - | Both buyers see 1 ticket left before either buys. Add tickets > 0 to AliceBuys and BobBuys to fix. |
| [Double-click checkout](https://tiger-tla.dev/playground?preset=double-charge) | - | Clicking Pay twice before a receipt arrives charges the card twice. Add ~receipt to ProcessPayment to fix. |
| [Cancel vs. ship race](https://tiger-tla.dev/playground?preset=cancel-vs-ship) | - | Warehouse starts packing while support cancels, leaving the order both shipped and refunded. Require order = "paid" in HandToCarrier to fix. |
| [Two ATMs, one account](https://tiger-tla.dev/playground?preset=atm-withdraw) | - | Two cards both see $100 before either withdraws $60, dropping the account to -$20. Re-check balance >= 60 on dispense to fix. |
| [Money vanishing mid-transfer](https://tiger-tla.dev/playground?preset=bank-transfer) | - | Splitting debit and credit into two separate steps lets an audit see $10 missing in between. |
| [Stale cache after update](https://tiger-tla.dev/playground?preset=stale-cache) | - | A slow reader loads the old price, the database updates to $20, then the reader writes $10 back into the cache. |
| [Reusable password reset link](https://tiger-tla.dev/playground?preset=reset-link) | - | Checking a one-time link before marking it used lets two requests both pass validation and reset the password twice. |
| [Rate limiter off-by-one](https://tiger-tla.dev/playground?preset=rate-limiter) | deadlock check | Using <= 3 instead of < 3 allows a 4th request through an API limit of 3 per window. |
| [Die Hard water jugs](https://tiger-tla.dev/playground?preset=diehard) | deadlock check | Puzzle: the rule claims 4 gallons is impossible, so the failing path is the shortest solution. |
| [River crossing](https://tiger-tla.dev/playground?preset=river) | deadlock check | Only 10 safe states exist. The path ferries the goat first and brings it back once. |
| [Tower of Hanoi](https://tiger-tla.dev/playground?preset=hanoi) | deadlock check | Three disks on three pegs, drawn as three linked triangles. The failing path is the 7-move solution. |
| [Bounded counter (off-by-one)](https://tiger-tla.dev/playground?preset=bounded-counter) | deadlock check | Checking <= Limit instead of < Limit lets the counter overshoot its limit by 1. |

### Getting stuck (dead ends)

| Example | Flags | What it shows |
|---|---|---|
| [Two-key vault](https://tiger-tla.dev/playground?preset=two-key-vault) | deadlock check | Alice grabs Key A and Bob grabs Key B; both wait forever. Have both grab Key A first to fix. |
| [Jammed exit door](https://tiger-tla.dev/playground?preset=room-capacity) | deadlock check | Up to 3 people can enter the room, but a flawed guard blocks the exit once the room is full. |
| [Polite phone call](https://tiger-tla.dev/playground?preset=blocking-handshake) | deadlock check | Both callers can decide to wait for the other to speak first, leaving the call frozen in silence. |
| [Dining philosophers](https://tiger-tla.dev/playground?preset=philosophers) | deadlock check | Everyone grabs the left fork first. Follow the path to the stuck state where nobody can eat. |

### Endless loops

| Example | Flags | What it shows |
|---|---|---|
| [Elevator skipping floor 3](https://tiger-tla.dev/playground?preset=starved-elevator) | - | The elevator bounces between floors 1 and 2 forever while floor 3 waits. Follow the loop on the graph. |
| [Bouncing web redirect](https://tiger-tla.dev/playground?preset=redirect-loop) | - | Login redirects to Home and Home redirects back to Login, so the browser loops forever and never finishes. |
| [Starvation](https://tiger-tla.dev/playground?preset=starvation) | - | Worker bob takes the lock again and again while alice waits. The loop shows why alice never gets in. |
| [Fair lock (strong fairness)](https://tiger-tla.dev/playground?preset=starvation-fixed) | - | Giving every waiting process a fair turn breaks the starvation loop. |
| [Reliable channel delivery](https://tiger-tla.dev/playground?preset=channel-delivery) | - | With a fair network, every sent message eventually gets acknowledged. |

### Concurrency & locks

| Example | Flags | What it shows |
|---|---|---|
| [Lost update](https://tiger-tla.dev/playground?preset=race) | - | Both workers read 0 before either writes. Increment counter + 1 directly instead of local[p] + 1 to fix. |
| [MESI cache coherence](https://tiger-tla.dev/playground?preset=mesi) | deadlock check | Three CPU caches share one line. Stop Write from clearing other copies and coherence breaks. |
| [FIFO ticket lock](https://tiger-tla.dev/playground?preset=ticket-lock) | deadlock check | Three threads draw numbered tickets in order; only one enters at a time. |
| [Bounded producer-consumer queue](https://tiger-tla.dev/playground?preset=bounded-queue) | deadlock check | Producer and consumer share a fixed-size queue that never overflows or goes negative. |
| [Reusable thread barrier](https://tiger-tla.dev/playground?preset=barrier-sync) | deadlock check | No worker leaves the meeting point until every worker has arrived. |

### Distributed protocols

| Example | Flags | What it shows |
|---|---|---|
| [Two-phase commit](https://tiger-tla.dev/playground?preset=two-phase-commit) | - | No participant commits while another aborts. Let Commit fire before every vote is in to break it. |
| [Two-phase commit (premature commit bug)](https://tiger-tla.dev/playground?preset=tpc-buggy) | - | Coordinator commits as soon as any single participant is ready, breaking all-or-nothing agreement. |
| [Lease-based lock](https://tiger-tla.dev/playground?preset=lease-lock) | deadlock check | The server expires a lease the client still trusts, then hands it out again: two holders at once. |
| [Raft election split vote](https://tiger-tla.dev/playground?preset=raft-election) | - | All three servers time out together, split the vote, and retry forever. |
| [Single-decree Paxos (Voting)](https://tiger-tla.dev/playground?preset=paxos-voting) | - | Any two majorities overlap, guaranteeing servers agree on at most one value. |
| [Quorum leader election](https://tiger-tla.dev/playground?preset=leader-election) | - | Each server votes at most once per term, so at most one leader can win. |
| [Alternating bit protocol](https://tiger-tla.dev/playground?preset=alternating-bit) | - | Messages and acks can drop. Ignore the alternating bit and a retry gets delivered twice. |
| [Self-stabilizing token ring](https://tiger-tla.dev/playground?preset=token-ring) | deadlock check | A fault corrupts a counter, yet every bad state still recovers back to a single token. |
| [EWD998 termination detection](https://tiger-tla.dev/playground?preset=ewd998) | - | Dijkstra's ring protocol for telling when a group of distributed workers has truly finished. |
| [Lamport's logical-clock mutex](https://tiger-tla.dev/playground?preset=lamport-mutex) | - | Lamport's logical-clock lock: nodes order requests by timestamp so only one enters at a time. |
| [Distributed spanning tree](https://tiger-tla.dev/playground?preset=span-tree) | - | Nodes swap distances with neighbors until the network settles into a single rooted tree. |

### PlusCal algorithms

| Example | Flags | What it shows |
|---|---|---|
| [Peterson's mutex (PlusCal)](https://tiger-tla.dev/playground?preset=pluscal-peterson) | deadlock check | Written in imperative PlusCal style. Swap raiseFlag and yieldTurn to let both workers collide. |
| [Naive flag lock (PlusCal bug)](https://tiger-tla.dev/playground?preset=pluscal-naive-lock) | deadlock check | Checking the other flag before raising your own lets both processes enter at once. |
| [Euclid's GCD (PlusCal P-syntax)](https://tiger-tla.dev/playground?preset=pluscal-euclid) | - | Euclid's algorithm in PlusCal, checking the final greatest common divisor of 12 and 8. |
| [Concurrent ATM overdraft (PlusCal)](https://tiger-tla.dev/playground?preset=pluscal-bank) | - | Two ATMs in PlusCal check the balance and withdraw in separate steps, causing an overdraft. |

### Proofs & huge state spaces

| Example | Flags | What it shows |
|---|---|---|
| [Bank transfers](https://tiger-tla.dev/playground?preset=symbolic-bank) | symbolic | A billion starting balances is too many to list. Induction proves the total never changes. |
| [Token bucket rate limiter (Symbolic)](https://tiger-tla.dev/playground?preset=symbolic-token-bucket) | symbolic | Proves the token bucket stays inside [0, 1,000,000] without listing every state. |
| [Unsafe accumulator (symbolic)](https://tiger-tla.dev/playground?preset=symbolic-overflow) | symbolic | Finds a counterexample across a million starting values without enumerating them all. |
| [Quorum votes](https://tiger-tla.dev/playground?preset=auto-symmetry) | symmetry | Eight interchangeable nodes: 6,561 states collapse to 45 unique shapes. |
| [Distributed lock server (symmetry)](https://tiger-tla.dev/playground?preset=auto-symmetry-locks) | symmetry | Five interchangeable clients share one lock: 112 states shrink to 11 unique shapes. |

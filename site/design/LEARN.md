# Learn: the lesson format

<!-- The rules for a Learn lesson (src/pages/learn/lesson/). The words follow design/COPY.md, the
     look follows DESIGN.md. The code cites the numbered rules below as "design/LEARN.md rule n". -->

## A lesson in one paragraph

A lesson is one machine and a few big buttons. Every button is a move that changes what happens,
and every result on screen comes from the real checker running on the spec as it stands at that
moment. The reader gets no quiz and no full editor. They watch it break, try the obvious repair,
watch the checker find the other order that still breaks it, then supply one condition themselves
(pick one of three, or type it) and check it. A quiet "Show the fix" plays the whole worked example
for anyone who only wants to watch: that earns "Viewed", never "Solved". The machine comes together
because each real change to the spec switches on the part that stands for it.

## Rules

1. **One machine, on the first screen, starting at "Start".** Never on its last step: in a lesson
   that gives the answer away. Home-page figures open on the last step; lesson figures do not (the
   figure runtime takes an initial step).
2. **One obvious button at a time.** Its label says what will happen in the story ("Run the sale",
   "Try it for Bob", "Let Bob buy first", "Check my change"). Never "Next", never a row of per-step
   buttons. One secondary text action may sit under it ("Show the fix", "Full spec").
3. **No prediction quiz, no "what went wrong?" click.** Tapping the red part after a failure teaches
   blame, and the blame is usually wrong (either buyer could have been the second). A choice appears
   only when two plausible moves are both still open and the reader sees the consequence of theirs
   ("Give it to seat 1" / "Give it to seat 2").
4. **The reader writes one line.** One blank in one spec line, shown in context: the action's name,
   the line above, the blank, the line below. They may type, or tap "Pick a condition" and choose
   from three real candidates. No phone keyboard opens until the blank is touched. Their condition
   goes into the real spec and the real checker runs it. Every candidate has its own true outcome and
   its own sentence: too weak, the bug replays; too strong, nobody can ever buy; right, every order
   passes.
5. **Three claims, never blurred.** Each result is one plain sentence of exactly one kind:
   - "One possible run": a path through the checker's actual result;
   - "ttla checked every order inside these limits": a full passing check, with the limits named;
   - "You solved the exercise": the reader's own edit passes and the intended behaviour holds.

   A pass is never drawn as a path. For a fixed spec the lesson shows one legal run chosen from the
   returned graph, labelled as an example, and stops at the first step that can no longer happen.
6. **Only the current spec can light the lamp.** Edit the line and the previous result clears. Never
   play a canned run that the spec on screen did not produce. If the checker fails to load or run,
   the lesson shows the real error and a "Retry" button.
7. **Judge the goal, not the author's answer.** A lesson's check is written as the behaviour wanted
   (the rule still holds, the rule itself was not weakened, each actor can still do the thing,
   nothing gets stuck), never as an exact state count. A state count may stay as a regression test
   on the supplied solution. A different correct fix must pass; a "fix" that passes the checker by
   changing the promise is told so in words.
8. **The spec stays within reach, not in the way.** The lines that matter and what they mean sit
   beside the machine. "Full spec" is a disclosure. "Open in the playground" carries the reader's
   current spec and config with it.
9. **Words are for someone who has never seen any of this.** The chapter prose in
   `src/pages/learn/chapters/` sets the register. One new term per beat, named after it is shown.
10. **Phone first.** One changing panel at 390 by 844: a short title, about 240 px of drawing, one
    caption, the relevant lines, one task. Replace the panel in place; never grow the page. Reduced
    motion gets the same numbered changes as stills. Buttons are real buttons with visible focus;
    the drawing is never the only way to act.
11. **Progress** has three levels: "Not started"; "Viewed" (watched "Show the fix", or reached the
    last beat without a correct edit of their own); "Solved" (their own condition passed).

## Which chapters get a machine

Chapter 2 (one ticket, two buyers) has the lesson. Chapter 5 (three engineers, three probes: the
drawing must show both the circular wait and the empty hands that break it) and chapter 7 (three
stations and a coordinator: a promise sent, a promise received and a decision delivered are three
different events) come next. Chapters 1, 3, 4 and 8 have physical subjects that could take a
smaller machine: three lamps; a ledger with an "on the way" column; one key and three clients; two
cash machines.

Chapter 6 never becomes hardware: its fix is an assumption about fairness, not a mechanism, and a
drawn queue would teach something false. It gets a repeating strip with the repeat marked "allowed
forever", then "excluded by our assumption".

A chapter without a lesson keeps its exercise in the same layout, on the design system, never as a
page of prose.

## Traps the checker shows

- Chapter 5 needs deadlock detection on: with it off, the broken table passes.
- A lasso trace (a run that loops, printed with "Back to state n") is not a straight list of steps:
  chapter 6's trace has one.
- Chapter 8's source is PlusCal: translate it to TLA+ before generating anything from it.
- Chapter 1's broken version passes (no rule mentions yellow). Its lesson is "no error is not the
  same as right", and there is no failing run to play.
- Chapter 5 has a valid fix that yields 13 states, and chapter 3 has a "fix" that changes the
  promise: rule 7 is why neither is judged by a state count.

## Docs

Two docs pages get a machine: the trace-conformance guide gets the tape reader (with the payment
log beside it as a named worked example), and "How ttla is built" gets the filing cabinet (naming
one card, so the page stands alone). No reference page, tutorial or other guide gets one; each gets
the small, exact aid its task needs: a before-and-after table, the diagnostic that confirms setup,
or the old command beside its replacement.

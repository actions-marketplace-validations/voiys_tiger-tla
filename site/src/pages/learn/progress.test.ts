/**
 * `LearnProgress` over an in-memory `KeyValueStore`: the stored format (the keys and JSON arrays readers already
 * have in their browsers), a mark that writes, and a value that does not decode (logged, no progress).
 */
import { describe, expect, test } from "bun:test";
import { Effect, Layer, Logger } from "effect";
import { KeyValueStore } from "effect/persistence";

import { LEARN_PROGRESS_KEY, LEARN_VIEWED_KEY, LearnProgress, MarkProgress, ReadProgress, progressIn } from "./progress.ts";

const memory = Layer.provideMerge(LearnProgress.layer, KeyValueStore.layerMemory);

/** Runs `effect` over a store seeded with `stored`, collecting what the service logged. */
const withStore = <A>(stored: Readonly<Record<string, string>>, effect: Effect.Effect<A, unknown, LearnProgress | KeyValueStore.KeyValueStore>) => {
  const logs: Array<string> = [];
  const logger = Logger.make<unknown, void>(({ message }) => {
    logs.push(Array.isArray(message) ? message.map(String).join(" ") : String(message));
  });
  const run = Effect.gen(function* () {
    const kv = yield* KeyValueStore.KeyValueStore;
    for (const [key, value] of Object.entries(stored)) yield* kv.set(key, value);
    return yield* effect;
  }).pipe(Effect.provide(memory), Effect.provide(Logger.layer([logger])));
  return Effect.runPromise(run).then((value) => ({ value, logs }));
};

const readNow = Effect.gen(function* () {
  const progress = yield* LearnProgress;
  return yield* progress.read;
});

describe("LearnProgress", () => {
  test("nothing stored: nothing started", async () => {
    const { value, logs } = await withStore({}, readNow);
    expect(value).toEqual({ solved: [], viewed: [] });
    expect(logs).toEqual([]);
  });

  test("reads the arrays the site has always stored, under their keys", async () => {
    const { value } = await withStore(
      { [LEARN_PROGRESS_KEY]: JSON.stringify(["01-states", "05-deadlock"]), [LEARN_VIEWED_KEY]: JSON.stringify(["02-nondeterminism"]) },
      readNow,
    );
    expect(value).toEqual({ solved: ["01-states", "05-deadlock"], viewed: ["02-nondeterminism"] });
    expect(progressIn(value, "01-states")).toBe("solved");
    expect(progressIn(value, "02-nondeterminism")).toBe("viewed");
    expect(progressIn(value, "03-invariants")).toBe("none");
  });

  test("a mark writes the same JSON array to its key, once per chapter, and answers with every level", async () => {
    const { value } = await withStore(
      { [LEARN_PROGRESS_KEY]: JSON.stringify(["01-states"]) },
      Effect.gen(function* () {
        const progress = yield* LearnProgress;
        const kv = yield* KeyValueStore.KeyValueStore;
        yield* progress.mark("05-deadlock", "solved");
        const again = yield* progress.mark("05-deadlock", "solved");
        const viewed = yield* progress.mark("02-nondeterminism", "viewed");
        return { again, viewed, solved: yield* kv.get(LEARN_PROGRESS_KEY), viewedRaw: yield* kv.get(LEARN_VIEWED_KEY) };
      }),
    );
    expect(value.again).toEqual({ solved: ["01-states", "05-deadlock"], viewed: [] });
    expect(value.viewed).toEqual({ solved: ["01-states", "05-deadlock"], viewed: ["02-nondeterminism"] });
    expect(value.solved).toBe(JSON.stringify(["01-states", "05-deadlock"]));
    expect(value.viewedRaw).toBe(JSON.stringify(["02-nondeterminism"]));
  });

  test("a value that does not decode is logged and counts as no progress; a mark then starts that level over", async () => {
    const { value, logs } = await withStore(
      { [LEARN_PROGRESS_KEY]: "{not json", [LEARN_VIEWED_KEY]: JSON.stringify({ not: "a list" }) },
      Effect.gen(function* () {
        const progress = yield* LearnProgress;
        const kv = yield* KeyValueStore.KeyValueStore;
        const read = yield* progress.read;
        const marked = yield* progress.mark("01-states", "solved");
        return { read, marked, stored: yield* kv.get(LEARN_PROGRESS_KEY) };
      }),
    );
    expect(value.read).toEqual({ solved: [], viewed: [] });
    expect(value.marked.solved).toEqual(["01-states"]);
    expect(value.stored).toBe(JSON.stringify(["01-states"]));
    expect(logs.some((line) => line.includes(LEARN_PROGRESS_KEY))).toBe(true);
    expect(logs.some((line) => line.includes(LEARN_VIEWED_KEY))).toBe(true);
  });
});

describe("the Commands over the service", () => {
  test("ReadProgress and MarkProgress answer from the store", async () => {
    const layer = Layer.mergeAll(ReadProgress.layer, MarkProgress.layer).pipe(Layer.provideMerge(memory));
    const answers = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const marked = yield* MarkProgress.make({ slug: "03-invariants", level: "viewed" }).effect;
          const read = yield* ReadProgress.make().effect;
          return { marked, read };
        }).pipe(Effect.provide(layer)),
      ),
    );
    expect(answers.marked).toEqual({ solved: [], viewed: ["03-invariants"] });
    expect(answers.read).toEqual(answers.marked);
  });
});

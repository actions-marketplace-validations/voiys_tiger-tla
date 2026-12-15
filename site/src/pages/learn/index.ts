/**
 * /learn (the chapter table) and /learn/:slug (a chapter), mounted by src/router.ts.
 *
 *   learnPage: PageView (id "learn")
 *   LEARN_CHAPTERS, re-exported from ./chapters/index.ts
 *
 * The markup is the DOM-free trees in ./tree.ts (the Worker renders the same
 * trees as no-JS HTML), turned into Foldkit through `toFoldkit`. Foldkit owns
 * the route, progress and the prediction checkpoint. The interactive parts
 * (toy, spec, state graph, challenge editor) live in one imperative
 * `LearnStudio` per chapter visit, attached to four keyed hosts in the tree;
 * the studio reports progress back through the inbound `progress` Port.
 *
 * The checker (WASM) is never requested on /learn, and on a chapter only once
 * the reader presses or focuses something in the studio (studio.ts).
 */
import "../../components/BilingualSpec.css";
import "./toys/toys.css";
import "./learn.css";

import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { Command, Mount, Port, Runtime, Subscription, type Update } from "foldkit";
import type { Html, HtmlBuilder } from "foldkit/html";
import { defineMessageUnion } from "foldkit/message";
import { modifyFields } from "foldkit/struct";

import { SITE_TITLES, setPageTitle, type LearnChapterDef, type PageView, type SiteRoute } from "../../contracts.ts";
import { toFoldkitElement } from "../../ui/foldkit.ts";
import { LEARN_CHAPTERS } from "./chapters/index.ts";
import { markSolved, markViewed, progressOf, readSolved, readViewed } from "./engine/progress.ts";
import { LearnStudio, type StudioPart } from "./engine/studio.ts";
import { mountLesson, type LessonProgress } from "./lesson/index.ts";
import { learnChapterTree, learnIndexTree } from "./tree.ts";

export { LEARN_CHAPTERS };

const chapterSlugOf = (route: SiteRoute): string | null => (route._tag === "LearnChapter" ? route.slug : null);

const findChapter = (slug: string): LearnChapterDef => {
  const chapter = LEARN_CHAPTERS.find((entry) => entry.slug === slug);
  if (chapter === undefined) throw new Error(`[tiger-tla learn] no chapter "${slug}" (the router only routes the eight known slugs)`);
  return chapter;
};

/** Same string the Worker puts in <title> for this URL (SITE_TITLES, contracts.ts). */
const titleFor = (slug: string | null): string => (slug === null ? SITE_TITLES.learnIndex : SITE_TITLES.chapter(findChapter(slug).title));

const PARTS: ReadonlySet<string> = new Set<StudioPart>(["toy", "spec", "graph", "challenge"]);

// ============================================================================
// Model / Message
// ============================================================================

const Pick = Schema.Struct({ slug: Schema.String, option: Schema.String });

const Model = Schema.Struct({
  slug: Schema.NullOr(Schema.String),
  solved: Schema.Array(Schema.String),
  viewed: Schema.Array(Schema.String),
  picks: Schema.Array(Pick),
});
type Model = typeof Model.Type;

const Message = defineMessageUnion({
  ChangedRoute: { slug: Schema.NullOr(Schema.String) },
  ChangedProgress: { solved: Schema.Array(Schema.String), viewed: Schema.Array(Schema.String) },
  Clicked: { name: Schema.String, arg: Schema.String },
  CompletedSetTitle: {},
  MountedStudioPart: {},
});
type Message = typeof Message.Type;

const SetTitle = Command.define("SetTitle", {
  args: { title: Schema.String },
  messages: [Message.CompletedSetTitle],
  execute: ({ title }) =>
    Effect.sync(() => {
      setPageTitle(title);
      return Message.CompletedSetTitle();
    }),
});

const ports = {
  inbound: {
    route: Port.inbound(Schema.Struct({ slug: Schema.NullOr(Schema.String) })),
    progress: Port.inbound(Schema.Struct({ solved: Schema.Array(Schema.String), viewed: Schema.Array(Schema.String) })),
  },
  outbound: {},
};

const update = (model: Model, message: Message): Update.Return<Model, Message> =>
  Message.match<Update.Return<Model, Message>>(message, {
    ChangedRoute: ({ slug }) =>
      slug === model.slug ? { model } : { model: modifyFields(model, { slug: () => slug }), commands: [SetTitle({ title: titleFor(slug) })] },
    ChangedProgress: ({ solved, viewed }) => ({ model: modifyFields(model, { solved: () => solved, viewed: () => viewed }) }),
    Clicked: ({ name, arg }) => {
      const slug = model.slug;
      if (slug === null) throw new Error(`[tiger-tla learn] action "${name}" outside a chapter`);
      switch (name) {
        case "learn:pick":
          return { model: modifyFields(model, { picks: (picks) => [...picks.filter((pick) => pick.slug !== slug), { slug, option: arg }] }) };
        case "learn:retry":
          return { model: modifyFields(model, { picks: (picks) => picks.filter((pick) => pick.slug !== slug) }) };
        default:
          throw new Error(`[tiger-tla learn] unknown action "${name}"`);
      }
    },
    CompletedSetTitle: () => ({ model }),
    MountedStudioPart: () => ({ model }),
  });

const subscriptions = Subscription.make<Model, Message>()(() => ({
  route: Port.subscriptionEntry(ports.inbound.route, ({ slug }) => Message.ChangedRoute({ slug })),
  progress: Port.subscriptionEntry(ports.inbound.progress, ({ solved, viewed }) => Message.ChangedProgress({ solved, viewed })),
}));

// ============================================================================
// Page
// ============================================================================

export const learnPage: PageView = {
  id: "learn",
  mount: (container, ctx) => {
    let sendProgress: (() => void) | null = null;
    let disposed = false;
    const studios = new Map<string, { readonly studio: LearnStudio; refs: number }>();

    const acquire = (slug: string): LearnStudio | null => {
      const entry = studios.get(slug);
      if (entry !== undefined) {
        entry.refs += 1;
        return entry.studio;
      }
      if (disposed) return null;
      const studio = new LearnStudio(findChapter(slug), ctx.wasm, {
        // The old exercise has no "Viewed": passing the challenge is "Solved".
        onPassed: (passedSlug) => {
          markSolved(passedSlug);
          sendProgress?.();
        },
        isPassed: (checkSlug) => readSolved().includes(checkSlug),
      });
      studios.set(slug, { studio, refs: 1 });
      return studio;
    };

    const release = (slug: string): void => {
      const entry = studios.get(slug);
      if (entry === undefined) return;
      entry.refs -= 1;
      if (entry.refs <= 0) {
        studios.delete(slug);
        entry.studio.destroy();
      }
    };

    const MountPart = Mount.define("LearnMountStudioPart", {
      args: { part: Schema.String, slug: Schema.String },
      messages: [Message.MountedStudioPart],
      execute: ({ element, part, slug }) =>
        Effect.gen(function* () {
          if (!PARTS.has(part)) throw new Error(`[tiger-tla learn] unknown studio part "${part}"`);
          const studioPart = part as StudioPart;
          yield* Effect.acquireRelease(
            Effect.sync(() => {
              const studio = acquire(slug);
              if (!(element instanceof HTMLElement)) throw new Error(`[tiger-tla learn] studio part "${part}" mounted on a non-HTML element`);
              studio?.attach(studioPart, element);
              return studio;
            }),
            (studio) =>
              Effect.sync(() => {
                if (studio === null) return;
                studio.detach(studioPart);
                release(slug);
              }),
          );
          return Message.MountedStudioPart();
        }),
    });

    /** A chapter's lesson (lesson/index.ts): mounted on its host, destroyed on unmount, like a toy. */
    const MountLesson = Mount.define("LearnMountLesson", {
      args: { slug: Schema.String },
      messages: [Message.MountedStudioPart],
      execute: ({ element, slug }) =>
        Effect.gen(function* () {
          yield* Effect.acquireRelease(
            Effect.sync(() => {
              if (!(element instanceof HTMLElement)) throw new Error(`[tiger-tla learn] lesson "${slug}" mounted on a non-HTML element`);
              return mountLesson(element, {
                wasm: ctx.wasm,
                navigate: ctx.navigate,
                onProgress: (progress: LessonProgress) => {
                  if (progress === "viewed") markViewed(slug);
                  else markSolved(slug);
                  sendProgress?.();
                },
              });
            }),
            (controller) => Effect.sync(() => controller.destroy()),
          );
          return Message.MountedStudioPart();
        }),
    });

    const view = (model: Model, h: HtmlBuilder<Message>): Html => {
      const progress = (slug: string) => progressOf(slug, model.solved, model.viewed);
      if (model.slug === null) return toFoldkitElement(h, learnIndexTree(LEARN_CHAPTERS, { progress }));
      const chapter = findChapter(model.slug);
      const pick = model.picks.find((entry) => entry.slug === chapter.slug)?.option ?? null;
      const tree = learnChapterTree(chapter, { chapters: LEARN_CHAPTERS, interactive: true, prediction: { pick }, progress: progress(chapter.slug) });
      return toFoldkitElement(h, tree, {
        action: (name, arg) => Message.Clicked({ name, arg }),
        mount: (name) => {
          if (name === "learn:lesson") return h.OnMount(MountLesson({ slug: chapter.slug }));
          const part = name.startsWith("learn:") ? name.slice("learn:".length) : "";
          if (!PARTS.has(part)) throw new Error(`[tiger-tla learn] no mount for "${name}"`);
          return h.OnMount(MountPart({ part, slug: chapter.slug }));
        },
      });
    };

    const program = Runtime.makeElement({
      Model,
      init: () => {
        const slug = chapterSlugOf(ctx.route);
        return {
          model: { slug, solved: [...readSolved()], viewed: [...readViewed()], picks: [] },
          commands: [SetTitle({ title: titleFor(slug) })],
        };
      },
      update,
      view,
      subscriptions,
      ports,
      container,
    });
    const handle = Runtime.embed(program);
    sendProgress = () => {
      if (!disposed) handle.ports.progress.send({ solved: [...readSolved()], viewed: [...readViewed()] });
    };

    return {
      updateRoute: (route) => {
        handle.ports.route.send({ slug: chapterSlugOf(route) });
      },
      dispose: () => {
        if (disposed) return;
        disposed = true;
        handle.dispose();
        // Mount finalizers normally release the studios; tear down any that an async release left behind.
        for (const entry of studios.values()) entry.studio.destroy();
        studios.clear();
        // Release this page's wasm lease (never terminate the shared worker).
        ctx.wasm.dispose();
      },
    };
  },
};

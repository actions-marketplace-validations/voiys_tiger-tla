/**
 * The CLI reference's command builder, a child component of the docs page: pick a subcommand, a run mode
 * and flags; read the command, what it does and the exit codes it can return. The logic is cliBuilder.ts
 * (pure); this is its Model, its Messages and its view on the site's kit.
 *
 *   CommandBuilder(h, { key: "cli-builder", props: { live } })
 *
 * - No Commands: every Message is a pure change of the Model. The command row's copy button is the kit's
 *   `CopyButton` (it owns its clipboard and its tip).
 * - One markup at every width: below 768 docs.css folds each option group, and the exit codes, behind
 *   their buttons (`data-open` says which are open, from the Model); wider, the buttons are not drawn and
 *   everything is open. A native `details` cannot do that: the server does not know the width.
 * - `live` is false in the served page and the frame it hydrates: the builder is inert until then, and
 *   dropped where scripting is off (`data-requires-js`).
 */
import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Collapsible } from "effect/ui/kit";

import { Button } from "../../components/ui/Button.ts";
import { Checkbox } from "../../components/ui/Checkbox.ts";
import { Input, InputControl, Select, SelectControl } from "../../components/ui/Field.ts";
import { kitFor, type Child, type Node, type SiteKit } from "../../components/ui/kit.ts";
import { Tabs } from "../../components/ui/Tabs.ts";
import { CLI_FLAGS, EXIT_CODES } from "../../content/docs/index.ts";
import { FACTS } from "../../facts.ts";
import { cx } from "../../ui/cx.ts";
import {
  BUILDER_OPTIONS,
  CHECK_MODES,
  INITIAL_BUILDER,
  SUBCOMMANDS,
  buildCommand,
  optionApplies,
  setOptionValue,
  toggleOption,
  valueOf,
  type BuilderIssue,
  type BuilderOption,
  type BuilderState,
  type CheckMode,
  type Subcommand,
} from "./cliBuilder.ts";
import { DOCS_COPY } from "./copy.ts";
import { inlineMarkdown } from "./markdown.ts";
import { BUILDER_ID } from "./outline.ts";

const C = DOCS_COPY.builder;

export type OptionGroup = BuilderOption["group"];

export const OPTION_GROUP_ORDER: ReadonlyArray<OptionGroup> = ["Inputs", "Search", "Storage", "Mode", "Coverage", "Translation", "Output"];

const EXIT_TABLE_ID = "cb-exit-codes";

const SubcommandSchema = Schema.Literals(SUBCOMMANDS.map((entry) => entry.id) as [Subcommand, ...Subcommand[]]);
const CheckModeSchema = Schema.Literals(CHECK_MODES.map((entry) => entry.id) as [CheckMode, ...CheckMode[]]);
const GroupSchema = Schema.Literals(OPTION_GROUP_ORDER as [OptionGroup, ...OptionGroup[]]);

export const BuilderModel = Schema.Struct({
  sub: SubcommandSchema,
  mode: CheckModeSchema,
  spec: Schema.String,
  trace: Schema.String,
  simParams: Schema.String,
  on: Schema.Array(Schema.String),
  values: Schema.Record(Schema.String, Schema.String),
  /**
   * The reader's choice for each option group's fold on a phone (opened or closed it, or worked in it).
   * A group with no entry is open when it is "Inputs" or holds a ticked option.
   */
  groupOpen: Schema.Record(Schema.String, Schema.Boolean),
  /** The exit codes' fold on a phone: closed until the reader opens it (it is most of the builder there). */
  exitCodesOpen: Schema.Boolean,
});
export type BuilderModel = typeof BuilderModel.Type;

export const BuilderMessage = UiSchema.TaggedEnum({
  SelectedSubcommand: { sub: SubcommandSchema },
  SelectedMode: { mode: CheckModeSchema },
  ToggledOption: { key: Schema.String },
  ChangedOptionValue: { key: Schema.String, value: Schema.String },
  ChangedSpec: { value: Schema.String },
  ChangedTrace: { value: Schema.String },
  ChangedSimParams: { value: Schema.String },
  ClickedReset: {},
  ToggledGroup: { group: GroupSchema, open: Schema.Boolean },
  ToggledExitCodes: { open: Schema.Boolean },
});
export type BuilderMessage = typeof BuilderMessage.Type;

/** The group an option belongs to (what the builder remembers as "worked in"). */
export const groupOfOption = (key: string): OptionGroup => {
  const group = BUILDER_OPTIONS.find((option) => option.key === key)?.group;
  if (group === undefined) throw new Error(`[docs/builder] option "${key}" has no group`);
  return group;
};

/** Whether a group's fold is open on a phone: the reader's choice, else "Inputs" or a ticked option. */
export const isGroupOpen = (state: Pick<BuilderModel, "sub" | "mode" | "on">, group: OptionGroup, groupOpen: Readonly<Record<string, boolean>> = {}): boolean =>
  groupOpen[group] ?? (group === "Inputs" || BUILDER_OPTIONS.some((option) => option.group === group && optionApplies(option, state) && state.on.includes(option.key)));

const stateOf = (model: BuilderModel): BuilderState => ({
  sub: model.sub,
  mode: model.mode,
  spec: model.spec,
  trace: model.trace,
  simParams: model.simParams,
  on: model.on,
  values: model.values,
});

const fromState = (state: BuilderState): Omit<BuilderModel, "groupOpen" | "exitCodesOpen"> => ({
  sub: state.sub,
  mode: state.mode,
  spec: state.spec,
  trace: state.trace,
  simParams: state.simParams,
  on: [...state.on],
  values: { ...state.values },
});

export const initialBuilderModel = (): BuilderModel => ({ ...fromState(INITIAL_BUILDER), groupOpen: {}, exitCodesOpen: false });

/** The group of an option the reader just worked in stays open from now on. */
const remember = (model: BuilderModel, key: string): Readonly<Record<string, boolean>> => {
  const group = groupOfOption(key);
  return model.groupOpen[group] === true ? model.groupOpen : { ...model.groupOpen, [group]: true };
};

const issueFor = (issues: ReadonlyArray<BuilderIssue>, key: string): string | null => issues.find((issue) => issue.key === key)?.message ?? null;

/** Plain text of an issue (they carry backticks) for an input's error line. */
const plain = (text: string): string => text.replace(/`/g, "");

/** What an option's checkbox says: the flag, and its argument when it takes one, as on the command line. */
const flagLabel = (option: BuilderOption): string =>
  option.kind === "toggle" ? option.flag : option.attached === true ? `${option.flag}${option.argLabel ?? ""}` : `${option.flag} ${option.argLabel ?? ""}`.trimEnd();

/** A fold drawn below 768 only (docs.css): the button names what it holds; `data-open` on the parent says it is open. */
/**
 * A fold below 768: the kit's Collapsible. Its panel stays in the page (`keepMounted: "css"`), so docs.css shows it
 * open from 768 up and folds it below by the root's `data-open` / `data-closed`; the Model owns `open`.
 */
const fold = <M>(
  h: Html.H<M>,
  k: SiteKit<M>,
  opts: {
    readonly key: string;
    readonly open: boolean;
    readonly onOpen: (open: boolean) => M;
    readonly root: Readonly<Record<string, string>>;
    readonly before?: ReadonlyArray<Child<M>>;
    readonly label: string;
    readonly panel: { readonly tag: "ul" | "div"; readonly class: string; readonly id: string };
    readonly children: ReadonlyArray<Child<M>>;
  },
) =>
  Collapsible(h, {
    key: opts.key,
    props: { open: opts.open, keepMounted: "css" },
    onEmit: { Toggled: ({ open }) => opts.onOpen(open), Settled: () => undefined },
    view: (collapsible) =>
      collapsible.root(h.div.attrs(opts.root)).children(
        ...(opts.before ?? []),
        collapsible
          .trigger(h.button.attrs({ class: "docs-builder-fold" }))
          .children(k.el("span", {}, [opts.label]), k.el("span", { class: "docs-builder-fold-mark", "aria-hidden": "true" })),
        collapsible.panel(h[opts.panel.tag].attrs({ class: opts.panel.class, id: opts.panel.id }))?.children(...opts.children) ?? null,
      ),
  });

/**
 * One option: a checkbox naming the flag in mono (so it reads like the command line) and, for a valued
 * option, its value control. A flag's issue or hint sits right under it and describes it.
 */
const optionRow = (h: Html.H<BuilderMessage>, k: SiteKit<BuilderMessage>, model: BuilderModel, option: BuilderOption, issue: string | null, hint: string | null): Node<BuilderMessage> => {
  const state = stateOf(model);
  const isOn = model.on.includes(option.key);
  const id = `cb-opt-${option.key}`;
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const value = valueOf(state, option);
  // The value beside the checkbox: named by aria-label (the checkbox names the flag), off until ticked.
  const aria = {
    ariaLabel: `${option.flag} ${option.argLabel ?? "value"}`,
    disabled: !isOn,
    ...(issue !== null ? { invalid: true, describedBy: errorId } : {}),
  };
  const onValue = (next: string) => BuilderMessage.ChangedOptionValue({ key: option.key, value: next });
  const control: Child<BuilderMessage> =
    option.kind === "toggle"
      ? null
      : option.kind === "choice"
        ? SelectControl(h, { ...aria, value, options: (option.choices ?? []).map((choice) => ({ value: choice, label: choice })), onChange: onValue })
        : InputControl(h, { ...aria, value, mono: true, placeholder: option.argLabel ?? "", spellcheck: false, autocomplete: "off", onInput: onValue });
  return k.el("li", { class: cx("docs-opt", issue !== null && "ui-field--invalid") }, [
    ...Checkbox(h, {
      id,
      label: [k.code(flagLabel(option))],
      checked: isOn,
      describedBy: [issue !== null ? errorId : "", hint !== null ? hintId : ""],
      onToggle: () => BuilderMessage.ToggledOption({ key: option.key }),
    }),
    control,
    issue !== null ? k.el("p", { class: "ui-field-error docs-opt-note", id: errorId }, inlineMarkdown(k, issue)) : null,
    hint !== null ? k.el("p", { class: "ui-field-hint docs-opt-note", id: hintId }, inlineMarkdown(k, hint)) : null,
  ]);
};

export const CommandBuilder = Html.component({
  name: "CommandBuilder",
  props: Schema.Struct({ live: Schema.Boolean }),
  model: BuilderModel,
  message: BuilderMessage,
}).make({
  init: () => initialBuilderModel(),
  update: {
    SelectedSubcommand: ($, { sub }) => $.evolve({ sub }),
    SelectedMode: ($, { mode }) => $.evolve({ mode }),
    ToggledOption: ($, { key }) => $.evolve({ ...fromState(toggleOption(stateOf($.model), key)), groupOpen: remember($.model, key) }),
    ChangedOptionValue: ($, { key, value }) => $.evolve({ ...fromState(setOptionValue(stateOf($.model), key, value)), groupOpen: remember($.model, key) }),
    ChangedSpec: ($, { value }) => $.evolve({ spec: value }),
    ChangedTrace: ($, { value }) => $.evolve({ trace: value }),
    ChangedSimParams: ($, { value }) => $.evolve({ simParams: value }),
    ClickedReset: ($) => $.evolve({ ...fromState(INITIAL_BUILDER), groupOpen: {} }),
    ToggledGroup: ($, { group, open }) => $.evolve({ groupOpen: { ...$.model.groupOpen, [group]: open } }),
    ToggledExitCodes: ($, { open }) => $.evolve({ exitCodesOpen: open }),
  },
  view: (h, model) => {
    const k = kitFor(h);
    const state = stateOf(model);
    const built = buildCommand(state, CLI_FLAGS);
    const sub = SUBCOMMANDS.find((entry) => entry.id === model.sub);
    if (sub === undefined) throw new Error(`[docs/builder] unknown subcommand "${model.sub}"`);
    const mode = CHECK_MODES.find((entry) => entry.id === model.mode);
    if (mode === undefined) throw new Error(`[docs/builder] unknown run mode "${model.mode}"`);
    const applicable = BUILDER_OPTIONS.filter((option) => optionApplies(option, state));
    const ignored =
      model.sub === "check"
        ? BUILDER_OPTIONS.filter((option) => option.sub === "check" && !optionApplies(option, state) && option.group !== "Mode" && option.group !== "Coverage")
        : [];
    const possible = new Set(built.exitCodes);
    const exitRows = EXIT_CODES.filter((entry) => possible.has(entry.code));
    const missing = [...possible].filter((codeValue) => !EXIT_CODES.some((entry) => entry.code === codeValue));
    if (missing.length > 0) throw new Error(`[docs/builder] exit codes ${missing.join(", ")} have no row in content/docs EXIT_CODES`);
    const errorOf = (key: string): { readonly error?: string } => {
      const issue = issueFor(built.issues, key);
      return issue === null ? {} : { error: plain(issue) };
    };

    const positional: ReadonlyArray<Child<BuilderMessage>> =
      model.sub === "lsp"
        ? [k.small([C.lspNote(FACTS.lspVersion)])]
        : [
            k.el("div", { class: "docs-builder-fields" }, [
              Input(h, { id: "cb-spec", label: C.fields.spec, value: model.spec, placeholder: "Spec.tla", mono: true, autocomplete: "off", onInput: (value) => BuilderMessage.ChangedSpec({ value }), ...errorOf("spec") }),
              model.sub === "conform" || (model.sub === "check" && model.mode === "trace")
                ? Input(h, {
                    id: "cb-trace",
                    label: C.fields.trace,
                    ...(model.sub === "check" ? { hint: C.fields.traceStdin } : {}),
                    value: model.trace,
                    placeholder: "trace.ndjson",
                    mono: true,
                    autocomplete: "off",
                    onInput: (value) => BuilderMessage.ChangedTrace({ value }),
                    ...errorOf("trace"),
                  })
                : null,
              model.sub === "check" && model.mode === "simulate"
                ? Input(h, {
                    id: "cb-sim",
                    label: C.fields.simParams,
                    value: model.simParams,
                    placeholder: "num=10,stats=basic",
                    mono: true,
                    autocomplete: "off",
                    onInput: (value) => BuilderMessage.ChangedSimParams({ value }),
                    ...errorOf("simParams"),
                  })
                : null,
            ]),
          ];

    const groups = OPTION_GROUP_ORDER.map((group) => {
      const options = applicable.filter((option) => option.group === group);
      if (options.length === 0) return null;
      const slug = group.toLowerCase();
      const labelId = `cb-group-${slug}`;
      const listId = `cb-opts-${slug}`;
      const open = isGroupOpen(model, group, model.groupOpen);
      // A labeled group, not a fieldset: a legend's rendering quirks ate the spacing above it.
      return fold(h, k, {
        key: `cb-group-${slug}`,
        open,
        onOpen: (next) => BuilderMessage.ToggledGroup({ group, open: next }),
        root: { class: "docs-builder-group", role: "group", "aria-labelledby": labelId },
        before: [k.el("p", { class: "ui-label docs-builder-group-label", id: labelId }, [C.groups[group]])],
        label: C.groupSummary(C.groups[group], options.length),
        panel: { tag: "ul", class: "docs-opts", id: listId },
        children: options.map((option) => optionRow(h, k, model, option, issueFor(built.issues, option.key), issueFor(built.hints, option.key))),
      });
    });

    const panel: ReadonlyArray<Child<BuilderMessage>> = [
      k.el("div", { class: "ui-flow docs-builder-panel" }, [
        k.el("p", { class: "ui-small" }, [...inlineMarkdown(k, sub.blurb), " ", k.code(sub.usage)]),
        model.sub === "check"
          ? k.el("div", { class: "docs-builder-fields" }, [
              Select(h, {
                id: "cb-mode",
                label: C.runMode,
                value: model.mode,
                options: CHECK_MODES.map((entry) => ({ value: entry.id, label: entry.label })),
                hint: plain(mode.blurb),
                onChange: (value) => {
                  const next = CHECK_MODES.find((entry) => entry.id === value);
                  if (next === undefined) throw new Error(`[docs/builder] unknown run mode "${value}"`);
                  return BuilderMessage.SelectedMode({ mode: next.id });
                },
              }),
            ])
          : null,
        ...positional,
        ...groups,
        ignored.length === 0 ? null : k.small([C.ignoredIn(mode.label), ...ignored.flatMap((option) => [" ", k.code(option.flag)])]),
      ]),
    ];

    return k.el("div", { class: "docs-builder ui-flow", id: `${BUILDER_ID}-tool`, "data-requires-js": "", ...(h.props.live ? {} : { inert: true }) }, [
      Tabs(h, {
        id: "cb-sub",
        label: C.subcommand,
        items: SUBCOMMANDS.map((entry) => ({ value: entry.id, label: entry.label, panel: entry.id === model.sub ? panel : [] })),
        value: model.sub,
        onSelect: (value) => BuilderMessage.SelectedSubcommand({ sub: value }),
        // The tabs are command names: mono, as on the command line.
        mono: true,
      }),
      k.el("div", { class: "docs-builder-result ui-flow" }, [
        k.el("div", { class: "docs-builder-bar" }, [k.label([C.command], { as: "p" }), Button(h, { variant: "line", label: C.reset, onPress: BuilderMessage.ClickedReset() })]),
        k.commandRow({ command: built.text }),
        // One polite region, always drawn; only its text changes.
        k.el(
          "div",
          { class: "docs-builder-issues", role: "status", "aria-live": "polite" },
          built.issues.length === 0
            ? []
            : [
                k.el("p", { class: "ui-small" }, [C.problems(built.issues.length)]),
                k.el("ul", { class: "ui-small" }, built.issues.map((issue) => k.el("li", {}, inlineMarkdown(k, issue.message)))),
              ],
        ),
      ]),
      k.el("div", { class: "ui-flow" }, [
        k.heading(3, [C.whatItDoes], { size: "h3" }),
        built.active.length === 0
          ? k.el("p", {}, inlineMarkdown(k, model.sub === "check" ? C.defaults : sub.blurb))
          : k.points(built.active.map((flag) => ({ lead: [k.code(flag.display)], body: inlineMarkdown(k, flag.summary) }))),
      ]),
      fold(h, k, {
        key: "cb-exits",
        open: model.exitCodesOpen,
        onOpen: (next) => BuilderMessage.ToggledExitCodes({ open: next }),
        root: { class: "docs-builder-exits" },
        label: C.commandExitCodes(exitRows.length),
        panel: { tag: "div", class: "docs-builder-exits-table", id: EXIT_TABLE_ID },
        children: [
          k.table({
            caption: C.exitCodes,
            head: [...C.exitHead],
            rows: exitRows.map((entry) => [String(entry.code), [k.code(entry.name)], inlineMarkdown(k, entry.meaning)]),
            numeric: [0],
            mobile: "stack",
            // Stacked on a phone, a row reads without labels: the code is its title, the name is mono, then its meaning.
            stackLabels: false,
          }),
        ],
      }),
    ]);
  },
});

/**
 * The CLI command builder's view as a ui tree (DOM-free). The logic lives in cliBuilder.ts; this
 * file only draws its state with the kit (tabs, select, inputs, checkboxes, command row, table).
 * Every control declares an action from BUILDER_ACTIONS; the docs page maps them to messages.
 *
 * One markup at every width: the Worker serves `builderTree(INITIAL_BUILDER)` as the page's first
 * frame and the app mounts the same tree, so nothing moves. Below 768px docs.css folds each option
 * group behind its button (`data-open` says which are open); wider, the button is not drawn and
 * every group is open.
 */
import { CLI_FLAGS, EXIT_CODES } from "../../content/docs/index.ts";
import { FACTS } from "../../facts.ts";
import { button, checkbox, code, commandRow, heading, input, label, points, select, small, table, tabs } from "../../ui/components.ts";
import { renderInlineMarkdown } from "../../ui/markdown.ts";
import { cx, el, type Child, type UiElement } from "../../ui/tree.ts";
import {
  BUILDER_OPTIONS,
  CHECK_MODES,
  SUBCOMMANDS,
  buildCommand,
  optionApplies,
  valueOf,
  type BuilderIssue,
  type BuilderOption,
  type BuilderState,
} from "./cliBuilder.ts";
import { DOCS_COPY } from "./copy.ts";

/** Action names. `value` and `toggle` carry the option key in the name / argument. */
export const BUILDER_ACTIONS = {
  sub: "docs:builder:sub",
  mode: "docs:builder:mode",
  toggle: "docs:builder:toggle",
  /** Prefix: `docs:builder:value:<key>` receives the control's value (input or change). */
  value: "docs:builder:value:",
  spec: "docs:builder:spec",
  trace: "docs:builder:trace",
  sim: "docs:builder:sim",
  reset: "docs:builder:reset",
  /** A folded option group's button (phones): the argument is the group. */
  group: "docs:builder:group",
  /** The exit codes' fold button (phones). */
  exits: "docs:builder:exits",
} as const;

/** The builder's heading id (also its "On this page" entry). */
export const BUILDER_ID = "command-builder";

const EXIT_TABLE_ID = "cb-exit-codes";

const C = DOCS_COPY.builder;

export type OptionGroup = BuilderOption["group"];

export const OPTION_GROUP_ORDER: ReadonlyArray<OptionGroup> = ["Inputs", "Search", "Storage", "Mode", "Coverage", "Translation", "Output"];

const issueFor = (issues: ReadonlyArray<BuilderIssue>, key: string): string | null => issues.find((issue) => issue.key === key)?.message ?? null;

/** Plain text of an issue (they carry backticks) for an input's error line. */
const plain = (text: string): string => text.replace(/`/g, "");

/** What an option's checkbox says: the flag, and its argument when it takes one, as on the command line. */
const flagLabel = (option: BuilderOption): string =>
  option.kind === "toggle" ? option.flag : option.attached === true ? `${option.flag}${option.argLabel ?? ""}` : `${option.flag} ${option.argLabel ?? ""}`.trimEnd();

/**
 * One option: a checkbox naming the flag in mono (so it reads like the command line) and, for a
 * valued option, its value control. A flag's issue or hint sits right under it and describes it.
 */
const optionRow = (state: BuilderState, option: BuilderOption, issue: string | null, hint: string | null): UiElement => {
  const isOn = state.on.includes(option.key);
  const id = `cb-opt-${option.key}`;
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const value = valueOf(state, option);
  const controlAria = {
    "aria-label": `${option.flag} ${option.argLabel ?? "value"}`,
    ...(issue !== null ? { "aria-invalid": "true", "aria-describedby": errorId } : {}),
    ...(isOn ? {} : { disabled: true, "aria-disabled": "true" }),
  } as const;
  const control: UiElement | null =
    option.kind === "toggle"
      ? null
      : option.kind === "choice"
        ? el(
            "select",
            { class: "ui-select", on: { change: `${BUILDER_ACTIONS.value}${option.key}` }, ...controlAria },
            (option.choices ?? []).map((choice) => el("option", { value: choice, ...(choice === value ? { selected: true } : {}) }, [choice])),
          )
        : el("input", {
            class: "ui-input ui-input--mono",
            type: "text",
            value,
            placeholder: option.argLabel ?? "",
            spellcheck: "false",
            autocomplete: "off",
            on: { input: `${BUILDER_ACTIONS.value}${option.key}` },
            ...controlAria,
          });
  return el("li", { class: cx("docs-opt", issue !== null && "ui-field--invalid") }, [
    checkbox({
      id,
      label: [code(flagLabel(option))],
      checked: isOn,
      describedBy: [issue !== null ? errorId : "", hint !== null ? hintId : ""],
      on: [BUILDER_ACTIONS.toggle, option.key],
    }),
    control,
    issue !== null ? el("p", { class: "ui-field-error docs-opt-note", id: errorId }, renderInlineMarkdown(issue)) : null,
    hint !== null ? el("p", { class: "ui-field-hint docs-opt-note", id: hintId }, renderInlineMarkdown(hint)) : null,
  ]);
};

/** "What it does": the active flags as the kit's points, each lead-in the flag in mono. */
const whatItDoes = (active: ReadonlyArray<{ readonly display: string; readonly summary: string }>): UiElement =>
  points(active.map((flag) => ({ lead: [code(flag.display)], body: renderInlineMarkdown(flag.summary) })));

export interface BuilderLayout {
  /**
   * What the reader chose for each option group's fold on a phone (opened or closed it, or worked in
   * it). A group with no entry is open when it is "Inputs" or holds a ticked option.
   */
  readonly groupOpen?: Readonly<Record<string, boolean>>;
  /** The exit-code table's fold on a phone. Default closed (it is most of the builder there). */
  readonly exitCodesOpen?: boolean;
}

/** A fold drawn below 768px only (docs.css): the button names what it holds; `data-open` on the parent says it is open. */
const foldButton = (text: string, open: boolean, controls: string, action: readonly [string, string]): UiElement =>
  el("button", { class: "docs-builder-fold", type: "button", "aria-expanded": open ? "true" : "false", "aria-controls": controls, on: { click: action } }, [
    el("span", {}, [text]),
    el("span", { class: "docs-builder-fold-mark", "aria-hidden": "true" }),
  ]);

/** The group an option belongs to (what the page remembers as "worked in"). */
export const groupOfOption = (key: string): OptionGroup | null => BUILDER_OPTIONS.find((option) => option.key === key)?.group ?? null;

/** Whether a group's fold is open on a phone: the reader's choice, else "Inputs" or a ticked option. */
export const isGroupOpen = (state: BuilderState, group: OptionGroup, groupOpen: Readonly<Record<string, boolean>> = {}): boolean =>
  groupOpen[group] ?? (group === "Inputs" || BUILDER_OPTIONS.some((option) => option.group === group && optionApplies(option, state) && state.on.includes(option.key)));

/** The builder: subcommand tabs, mode, inputs, options, the command, what it does and its exit codes. */
export const builderTree = (state: BuilderState, layout: BuilderLayout = {}): UiElement => {
  const built = buildCommand(state, CLI_FLAGS);
  const sub = SUBCOMMANDS.find((entry) => entry.id === state.sub);
  if (sub === undefined) throw new Error(`[docs/builder] unknown subcommand "${state.sub}"`);
  const mode = CHECK_MODES.find((entry) => entry.id === state.mode);
  if (mode === undefined) throw new Error(`[docs/builder] unknown run mode "${state.mode}"`);
  const applicable = BUILDER_OPTIONS.filter((option) => optionApplies(option, state));
  const ignored =
    state.sub === "check"
      ? BUILDER_OPTIONS.filter((option) => option.sub === "check" && !optionApplies(option, state) && option.group !== "Mode" && option.group !== "Coverage")
      : [];
  const possible = new Set(built.exitCodes);
  const exitRows = EXIT_CODES.filter((entry) => possible.has(entry.code));
  const missing = [...possible].filter((codeValue) => !EXIT_CODES.some((entry) => entry.code === codeValue));
  if (missing.length > 0) throw new Error(`[docs/builder] exit codes ${missing.join(", ")} have no row in content/docs EXIT_CODES`);

  const positional: ReadonlyArray<Child> =
    state.sub === "lsp"
      ? [small([C.lspNote(FACTS.lspVersion)])]
      : [
          el("div", { class: "docs-builder-fields" }, [
            input({
              id: "cb-spec",
              label: C.fields.spec,
              value: state.spec,
              placeholder: "Spec.tla",
              mono: true,
              autocomplete: "off",
              onInput: BUILDER_ACTIONS.spec,
              ...(issueFor(built.issues, "spec") !== null ? { error: plain(issueFor(built.issues, "spec") ?? "") } : {}),
            }),
            state.sub === "conform" || (state.sub === "check" && state.mode === "trace")
              ? input({
                  id: "cb-trace",
                  label: C.fields.trace,
                  ...(state.sub === "check" ? { hint: C.fields.traceStdin } : {}),
                  value: state.trace,
                  placeholder: "trace.ndjson",
                  mono: true,
                  autocomplete: "off",
                  onInput: BUILDER_ACTIONS.trace,
                  ...(issueFor(built.issues, "trace") !== null ? { error: plain(issueFor(built.issues, "trace") ?? "") } : {}),
                })
              : null,
            state.sub === "check" && state.mode === "simulate"
              ? input({
                  id: "cb-sim",
                  label: C.fields.simParams,
                  value: state.simParams,
                  placeholder: "num=10,stats=basic",
                  mono: true,
                  autocomplete: "off",
                  onInput: BUILDER_ACTIONS.sim,
                  ...(issueFor(built.issues, "simParams") !== null ? { error: plain(issueFor(built.issues, "simParams") ?? "") } : {}),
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
    const open = isGroupOpen(state, group, layout.groupOpen);
    // A labelled group, not a fieldset: a legend's rendering quirks ate the spacing above it.
    return el("div", { class: "docs-builder-group", role: "group", "aria-labelledby": labelId, ...(open ? { "data-open": "" } : {}) }, [
      el("p", { class: "ui-label docs-builder-group-label", id: labelId }, [C.groups[group]]),
      foldButton(C.groupSummary(C.groups[group], options.length), open, listId, [BUILDER_ACTIONS.group, group]),
      el(
        "ul",
        { class: "docs-opts", id: listId },
        options.map((option) => optionRow(state, option, issueFor(built.issues, option.key), issueFor(built.hints, option.key))),
      ),
    ]);
  });

  const panel: ReadonlyArray<Child> = [
    el("div", { class: "ui-flow docs-builder-panel" }, [
      el("p", { class: "ui-small" }, [...renderInlineMarkdown(sub.blurb), " ", code(sub.usage)]),
      state.sub === "check"
        ? el("div", { class: "docs-builder-fields" }, [
            select({
              id: "cb-mode",
              label: C.runMode,
              value: state.mode,
              options: CHECK_MODES.map((entry) => ({ value: entry.id, label: entry.label })),
              hint: plain(mode.blurb),
              onChange: BUILDER_ACTIONS.mode,
            }),
          ])
        : null,
      ...positional,
      ...groups,
      ignored.length === 0
        ? null
        : small([C.ignoredIn(mode.label), ...ignored.flatMap((option) => [" ", code(option.flag)])]),
    ]),
  ];

  return el("div", { class: "docs-builder ui-flow", id: `${BUILDER_ID}-tool` }, [
    tabs({
      id: "cb-sub",
      label: C.subcommand,
      items: SUBCOMMANDS.map((entry) => ({ id: entry.id, label: entry.label, panel: entry.id === state.sub ? panel : [] })),
      selected: state.sub,
      action: (id) => [BUILDER_ACTIONS.sub, id],
      // The tabs are command names: mono, as on the command line.
      mono: true,
    }),
    el("div", { class: "docs-builder-result ui-flow" }, [
      el("div", { class: "docs-builder-bar" }, [
        label([C.command], { as: "p" }),
        button({ label: C.reset, variant: "line", on: [BUILDER_ACTIONS.reset, ""] }),
      ]),
      commandRow({ command: built.text }),
      // One polite region, always mounted; only its text changes.
      el(
        "div",
        { class: "docs-builder-issues", role: "status", "aria-live": "polite" },
        built.issues.length === 0
          ? []
          : [
              el("p", { class: "ui-small" }, [C.problems(built.issues.length)]),
              el("ul", { class: "ui-small" }, built.issues.map((issue) => el("li", {}, renderInlineMarkdown(issue.message)))),
            ],
      ),
    ]),
    el("div", { class: "ui-flow" }, [
      heading(3, [C.whatItDoes], { size: "h3" }),
      built.active.length === 0
        ? el("p", {}, renderInlineMarkdown(state.sub === "check" ? C.defaults : sub.blurb))
        : whatItDoes(built.active),
    ]),
    el("div", { class: "docs-builder-exits", ...(layout.exitCodesOpen === true ? { "data-open": "" } : {}) }, [
      foldButton(C.allExitCodes(exitRows.length), layout.exitCodesOpen === true, EXIT_TABLE_ID, [BUILDER_ACTIONS.exits, ""]),
      el("div", { class: "docs-builder-exits-table", id: EXIT_TABLE_ID }, [
        table({
          caption: C.exitCodes,
          head: [...C.exitHead],
          rows: exitRows.map((entry) => [String(entry.code), [code(entry.name)], renderInlineMarkdown(entry.meaning)]),
          numeric: [0],
          mobile: "stack",
          // Stacked on a phone, a row reads without labels: the code is its title, the name is mono, then its meaning.
          stackLabels: false,
        }),
      ]),
    ]),
  ]);
};

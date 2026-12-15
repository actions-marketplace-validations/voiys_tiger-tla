/**
 * "The two files and the full output", the tabs of home cell 2: Oversell.tla, Oversell.cfg and the full
 * output of the command, a component that owns which one is shown (the kit's `Tabs`, src/components/ui).
 *
 *   FileTabs(h, { key: "home-files" })
 *
 * - Oversell.tla opens on the step that breaks the rule and the rule's line, at their real numbers
 *   (POLISH H2); "Show all 37 lines" is a native `details` that opens the whole file in place
 *   (landing.css swaps the two, no script).
 * - Every panel is drawn; without scripting they show stacked under their titles (`Tabs`).
 */
import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { kitFor } from "../../components/ui/kit.ts";
import { Tabs } from "../../components/ui/Tabs.ts";
import { WRITE, definitionLines, lineOf, specLineOf } from "./copy.ts";

export const FILE_TABS = ["tla", "cfg", "output"] as const;
export const FileTab = Schema.Literals(FILE_TABS);
export type FileTab = typeof FileTab.Type;

export const FileTabsMessage = UiSchema.TaggedEnum({
  SelectedFileTab: { tab: FileTab },
});

/** Oversell.tla as the tab shows it: numbered, the breaking step and the rule marked, no title (the tab names it). */
const specBlock = (tla: string) =>
  ({
    title: WRITE.tabs.tla,
    code: tla,
    lang: "tla",
    numbered: true,
    showTitle: false,
    marks: definitionLines(tla, WRITE.breakingStep),
    violated: [{ line: specLineOf(tla, `${WRITE.rule} ==`) }],
  }) as const;

export const FileTabs = Html.component({
  name: "FileTabs",
  model: Schema.Struct({ tab: FileTab }),
  message: FileTabsMessage,
}).make({
  init: () => ({ tab: "tla" as const }),
  update: {
    SelectedFileTab: ($, { tab }) => $.evolve({ tab }),
  },
  view: (h, model) => {
    const k = kitFor(h);
    const tla = WRITE.files.tla;
    const full = WRITE.fullOutput.output;
    return Tabs<FileTab, typeof FileTabsMessage.Type>(h, {
      id: "home-files",
      label: WRITE.tabsLabel,
      value: model.tab,
      onSelect: (tab) => FileTabsMessage.SelectedFileTab({ tab }),
      items: [
        {
          value: "tla",
          label: WRITE.tabs.tla,
          panel: [
            k.el("div", { class: "home-code" }, [
              k.codeBlock({ ...specBlock(tla), ranges: WRITE.excerpt, regionLabel: WRITE.excerptRegion, class: "home-code-excerpt" }),
              k.details({ summary: WRITE.showAll, class: "home-code-all" }, [k.codeBlock(specBlock(tla))]),
            ]),
          ],
        },
        { value: "cfg", label: WRITE.tabs.cfg, panel: [k.codeBlock({ title: WRITE.tabs.cfg, code: WRITE.files.cfg, lang: "cfg", numbered: true, showTitle: false })] },
        {
          value: "output",
          label: WRITE.tabs.output,
          panel: [
            k.terminalBlock({
              command: WRITE.fullOutput.command,
              output: full,
              regionLabel: WRITE.fullOutputRegion,
              violated: [{ line: lineOf(full, WRITE.printed.bugLine), note: WRITE.printed.bugNote }],
            }),
          ],
        },
      ],
    });
  },
});

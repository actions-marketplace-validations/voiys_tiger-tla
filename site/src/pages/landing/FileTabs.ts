/**
 * "The two files and the full output", the tabs of home cell 2: Oversell.tla, Oversell.cfg and the full
 * output of the command, a component that owns which one is shown (the kit's `Tabs`, src/components/ui).
 *
 *   FileTabs(h, { key: "home-files" })
 *
 * - Oversell.tla opens on the step that breaks the rule and the rule's line, at their real numbers
 *   (POLISH H2). "Show all 37 lines" sits above the code and opens the whole file in place, so the toggle
 *   never moves under the pointer; open, it says "Show fewer lines". It is a `details` the Model owns
 *   (`showAll`), so it opens without scripting too (landing.css hides the excerpt while it is open).
 * - One copy button for the file, on the whole file: the excerpt has none. Copying, or selecting the text
 *   when the clipboard refuses, always acts on the 37 lines the button names.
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
  ToggledShowAll: { open: Schema.Boolean },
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
  model: Schema.Struct({ tab: FileTab, showAll: Schema.Boolean }),
  message: FileTabsMessage,
}).make({
  init: () => ({ tab: "tla" as const, showAll: false }),
  update: {
    SelectedFileTab: ($, { tab }) => $.evolve({ tab }),
    ToggledShowAll: ($, { open }) => $.evolve({ showAll: open }),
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
              k.details(
                {
                  summary: model.showAll ? WRITE.showFewer : WRITE.showAll,
                  class: "home-code-all",
                  open: model.showAll,
                  onToggle: (open) => FileTabsMessage.ToggledShowAll({ open }),
                },
                [k.codeBlock(specBlock(tla))],
              ),
              k.codeBlock({ ...specBlock(tla), copy: false, ranges: WRITE.excerpt, regionLabel: WRITE.excerptRegion, class: "home-code-excerpt" }),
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

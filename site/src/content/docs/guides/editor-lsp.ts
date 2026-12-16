import { FACTS } from "../../../facts.ts";
import { defineDoc, md, table } from "../support.ts";

/**
 * Every editor snippet below is copied from `docs/LSP.md` without changes.
 * The LSP reference (`/docs/reference/lsp`) lists what the server answers.
 */
export const editorLsp = defineDoc({
  quadrant: "guides",
  slug: "editor-lsp",
  title: "Set up your editor",
  description:
    "Connect Neovim, Helix, Zed or VS Code to the language server built into ttla: the config for each editor, a check that it works, and fixes for a silent server.",
  directAnswer: `Point your editor at the command \`ttla lsp\`. It starts a Language Server Protocol ${FACTS.lspVersion} server on stdio for \`.tla\` and \`.cfg\` files, with diagnostics, quick-fixes, completion, hover, go-to-definition, references and semantic highlighting. The server is part of the \`ttla\` binary, so there is no second install.`,
  keywords: ["lsp", "language server", "editor", "neovim", "nvim-lspconfig", "helix", "zed", "vs code", "vscode-languageclient", "diagnostics"],
  order: 4,
  relatedPaths: ["/docs/reference/lsp", "/docs/guides/pluscal", "/docs/tutorials/first-spec", "/docs/reference/cli"],
  sections: [
    {
      heading: "Before you start",
      body: md`
The editor must be able to find the binary. In the environment the editor is launched from, run:

\`\`\`sh
ttla -version
\`\`\`

If that fails inside the editor and works in a terminal, the editor has a different \`PATH\`. Put the absolute path (\`command -v ttla\`) in the configuration in place of \`ttla\`.
`,
    },
    {
      heading: "Neovim",
      body: md`
### Neovim 0.11+ (\`vim.lsp.config\`)

\`\`\`lua
vim.filetype.add({
  extension = {
    tla = "tlaplus",
    cfg = "tlaplus-cfg",
  },
})

vim.lsp.config("tiger_tla", {
  cmd = { "ttla", "lsp" },
  filetypes = { "tlaplus", "tlaplus-cfg" },
  root_markers = { ".git" },
})

vim.lsp.enable("tiger_tla")
\`\`\`

### \`nvim-lspconfig\` (Neovim 0.10)

\`\`\`lua
local lspconfig = require("lspconfig")
local configs = require("lspconfig.configs")

if not configs.tiger_tla then
  configs.tiger_tla = {
    default_config = {
      cmd = { "ttla", "lsp" },
      filetypes = { "tlaplus", "tlaplus-cfg" },
      root_dir = lspconfig.util.find_git_ancestor,
      single_file_support = true,
    },
  }
end

lspconfig.tiger_tla.setup({})
\`\`\`

For the 0.10 form, add the \`vim.filetype.add\` block from the 0.11 form, so \`.tla\` and \`.cfg\` files get the two filetypes.
`,
    },
    {
      heading: "Helix",
      body: md`
Add to \`~/.config/helix/languages.toml\`:

\`\`\`toml title="languages.toml"
[language-server.tiger-tla]
command = "ttla"
args = ["lsp"]

[[language]]
name = "tlaplus"
scope = "source.tlaplus"
file-types = ["tla", "cfg"]
comment-token = "\\*"
language-servers = ["tiger-tla"]
\`\`\`

Run \`hx --health tlaplus\` to confirm that Helix found the server.
`,
    },
    {
      heading: "Zed",
      body: md`
Add a custom language server in \`~/.config/zed/settings.json\`, or declare the \`tiger-tla\` server in a local Zed extension:

\`\`\`json title="settings.json"
{
  "lsp": {
    "tiger-tla": {
      "binary": {
        "path": "ttla",
        "arguments": ["lsp"]
      }
    }
  },
  "languages": {
    "TLA+": {
      "language_servers": ["tiger-tla"]
    }
  }
}
\`\`\`
`,
    },
    {
      heading: "VS Code",
      body: md`
Configure a stdio LSP client to launch the server. That can be \`vscode-languageclient\` in a workspace extension, or the custom language server path of the TLA+ extension:

\`\`\`json
{
  "command": "ttla",
  "args": ["lsp"],
  "documentSelector": [
    { "scheme": "file", "language": "tlaplus" },
    { "scheme": "file", "pattern": "**/*.tla" },
    { "scheme": "file", "pattern": "**/*.cfg" }
  ]
}
\`\`\`

A minimal \`extension.ts\` using \`vscode-languageclient\`:

\`\`\`ts title="extension.ts"
import * as vscode from "vscode";
import { LanguageClient } from "vscode-languageclient/node";

let client: LanguageClient;

export function activate() {
  client = new LanguageClient(
    "tiger-tla",
    "tiger-tla Language Server",
    { command: "ttla", args: ["lsp"] },
    {
      documentSelector: [
        { scheme: "file", pattern: "**/*.tla" },
        { scheme: "file", pattern: "**/*.cfg" },
      ],
    }
  );
  client.start();
}

export function deactivate() {
  return client?.stop();
}
\`\`\`
`,
    },
    {
      heading: "Any other editor",
      body: md`
Any LSP client that can start a stdio server works. Give it these settings:

${table(
  ["Setting", "Value"],
  [
    ["Command", "`ttla lsp`"],
    ["Transport", "stdio"],
    ["Files", "`*.tla` and `*.cfg`"],
    ["Initialization options", "none"],
  ],
)}

Open the \`.cfg\` and its \`.tla\` in the same session. The server then links the two:

- Go-to-definition jumps from a name in the \`.cfg\` to the operator in the module.
- An undefined name in the \`.cfg\` is an error.
- A \`CONSTANT\` with no assignment is flagged in the module.
`,
    },
    {
      heading: "Check that it works",
      body: md`
Open a \`.tla\` file and break it. Remove the \`UNCHANGED\` line from an action that leaves a variable alone:

\`\`\`tla
Read(w) ==
  /\ pc[w] = "read"
  /\ local' = [local EXCEPT ![w] = counter]
  /\ pc' = [pc EXCEPT ![w] = "write"]
\`\`\`

The name \`Read\` gets a warning:

\`\`\`text
Action 'Read' does not specify next-state value for: counter
\`\`\`

Ask the editor for code actions on that line and apply **Add UNCHANGED counter**. It appends \`/\ UNCHANGED counter\` to the action, and the warning goes away.

Then hover \`EXCEPT\`, or a standard-library name such as \`Cardinality\`. A popup with a one-line description means hover works:

\`\`\`text
Cardinality(S)
From FiniteSets (arity 1). Number of elements in finite set S.
\`\`\`
`,
    },
    {
      heading: "If nothing happens",
      body: md`
${table(
  ["Symptom", "Check"],
  [
    [
      "No diagnostics, no hover",
      "The server did not start. Run `ttla lsp` in a terminal. It waits for input and prints nothing (Ctrl-C to quit). If the shell cannot find the command, use the absolute path in the editor config.",
    ],
    [
      "Works for `.tla`, not for `.cfg`",
      "The `.cfg` file type is not mapped to the server. In Neovim, add the `vim.filetype.add` block. In VS Code, add the `**/*.cfg` pattern.",
    ],
    [
      "A `.cfg` shows no diagnostics and go-to-definition does nothing",
      "The matching `.tla` is not open. The server links a `.cfg` to a module only when both are open in the same session. It does not read the module from disk.",
    ],
    [
      "Highlighting does not change",
      "Semantic tokens are off in the editor, or the theme overrides them. The server sends them on request only (`textDocument/semanticTokens/full`).",
    ],
    [
      "A request fails with `Method not found`",
      "The editor asked for something the server does not provide, such as formatting or rename. The full list is in the [LSP reference](/docs/reference/lsp).",
    ],
  ],
)}
`,
    },
  ],
});

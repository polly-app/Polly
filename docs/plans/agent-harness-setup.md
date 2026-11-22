# One harness for the office, and how agents answer

## Why

Until now each agent had a harness of its own (Claude Code for one, Codex for another), picked in
the hire sheet and changed from Setup in the chat, with the model and reasoning level chosen per
agent as well. That made the office hard to reason about: different agents behaved differently for
no reason the user had chosen, and there was no single place that said how Polly signs in.

Polly now runs every agent on **one harness at a time**. The user chooses it once when the office
is set up, and can change it later in Settings. The same goes for how the harness signs in, which
model and effort it uses, and how agents talk to the user.

Reference: agentes.chat (github.com/agentes-chat/agentes-chat) was studied for its sign-in choices,
its "How agents talk to you" setting and its "Show what agents did" setting. Polly differs on
purpose: agentes.chat lets each agent pick its own harness ("brain") and uses a judge model for
"Automático"; Polly keeps one harness for the whole office and lets Auto mean "the harness's own
choice".

## What the user sees

### First run: Set up your office

On a backend that has never been set up, the title screen's button reads **Set up your office**
(Enter does the same). A light card replaces the title copy, in four steps:

1. **Choose a harness**: every harness Polly knows (Claude Code, Codex CLI, Kiro CLI, Gemini CLI,
   OpenCode, Goose, Hermes Agent), installed ones first, each with how it signs in. A harness that
   is not installed shows its install command with a Copy button.
2. **Sign in**: two cards when the harness has both ways in:
   - **Its plan or account** (for example "Claude plan: Pro, Max, Team or Enterprise"). Polly shows
     the one terminal command to sign in (`claude auth login`, `codex login`, `kiro-cli login`...)
     with Copy, and for Claude Code reads whether it is signed in and to which plan ("Signed in ·
     Max plan", "Check again").
   - **API key**: the providers that harness can think with as chips (for Claude Code: Anthropic,
     OpenRouter, Z.ai, Kimi, MiniMax, DeepSeek), a password field with the key's usual prefix as a
     hint, and a "Create a … key" link. A saved key is never shown again ("saved on this Mac",
     Replace, Remove). A key already in the backend's environment counts and wins.
3. **Model and effort**: both start on **Auto**, which leaves the choice to the harness. Claude Code
   lists Polly's own current models by full name: **Fable 5.2, Opus 5.5, Sonnet 5.5** (the ACP
   adapter's own list lags behind with bare aliases). Other harnesses list the models they report
   over ACP. **Haiku is never offered**, saved or used. Polly starts
   the harness once in an empty folder to check that it runs and is signed in, and to read the
   models it offers over ACP ("Starting Claude Code to check it and read its models…", then "Claude
   Code started and is ready for your agents", or the reason it did not). A model the harness knows
   by name can also be typed. Effort lists the harness's own reasoning levels when it offers them
   over ACP, otherwise the ones Polly can set (Claude Code: Low, Medium, High, Extra high, Max).
4. **How agents answer you**: Words (Simple, Technical) and Length (Short, Balanced, Detailed),
   with a sample reply that changes with the choice.

"Set up later" closes the card at any step and opens the office; Settings has everything. The
built-in demo (no backend) skips the setup.

### Settings

A new group, **Your agents**, sits first on the Settings page with two cards:

- **The harness** (its logo and name, "Claude plan · Haiku · Low effort", Ready / Needs a key /
  Not installed). Its panel has three sections: Harness (switching asks first: "Switch every agent
  to Codex CLI? Each one starts a new session on it; chats stay on screen. Model and effort go back
  to Auto."), Sign in, and Model and effort. "Where new agents work" stays below.
- **How agents answer**: Words, Length, **Steps under each reply** and **Thinking**, with the
  sample reply.

### In the chat and the hire sheet

- An agent's **Setup** no longer picks a harness, model or reasoning level. It shows the office's
  harness on one row ("Claude Code · Claude plan · Auto model · Auto effort", "Change in Settings")
  and keeps the folder and the harness's own per-agent settings, such as the mode.
- The **hire sheet** shows what the new agent will run on instead of a harness dropdown.
- With **Steps under each reply** off, finished steps are hidden; live steps always show, and so
  does a failed step (it says why a message got no answer). With **Thinking** off, finished thinking
  is hidden.

## How it works

### The office's setup (backend `harness_setup.py`)

Stored in the user's `settings.json` under `harness` (readable by the user only, next to the voice
key): the harness id, `auth` (`account` or `key`), the provider, one key per provider (so switching
providers loses nothing), `model` and `effort` (`auto` by default), and `setupDone`.

- `GET /settings/harness`: the setup, whether each provider has a key (never the key), the
  models the harness reported (null until it has been started once), its effort levels, `ready`
  and `problem`.
- `PUT /settings/harness`: any of the above, plus `apiKey` (empty string forgets it). A new
  harness goes back to Auto and its own default sign-in. Every change moves every agent (below).
- `POST /settings/harness/check`: starts the harness in an empty folder, reads its session
  settings, and for an account sign-in asks the harness whether it is signed in.
- `GET /settings/harness/account`: the account check alone (Claude Code: `claude auth status
  --json`).
- `GET /harnesses` now also lists each harness's account, sign-in command, providers (name, key
  page, key prefix) and install command.

The harness catalog (`harnesses.py`) carries, per harness: the account it signs in with and the
command for it, its API-key providers (the variables each key goes in, fixed variables such as
`ANTHROPIC_BASE_URL` for Anthropic-compatible providers, and variables to remove), how effort is
set (over ACP, or a variable such as `CLAUDE_CODE_EFFORT_LEVEL`), the variable a model name goes in
when the harness does not list it (`ANTHROPIC_MODEL`, `GEMINI_MODEL`, `GOOSE_MODEL`), and its
install command.

### What a session gets

Every session starts from the office's setup:

- **Environment**: every key variable any of the harness's providers uses is removed first, so a
  stray key in Polly's own environment never takes over; then the chosen provider's key and fixed
  variables are set. Signing in with the account sends no key at all.
- **Model and effort**: a model from Polly's own list (Claude Code) is set through the adapter's
  own model setting when it offers the same model by name ("Sonnet 5.5" is its `sonnet`), else by
  exact id in the harness's variable (`ANTHROPIC_MODEL=claude-sonnet-5-5`). Otherwise both are set over ACP
  (`session/set_config_option`, by the setting's category `model` / `thought_level`) when the
  harness offers them, else through the harness's variable.
- **Adapters**: Claude Code and Codex run through the maintained adapters,
  `@agentclientprotocol/claude-agent-acp` and `@agentclientprotocol/codex-acp` (the old
  `@zed-industries` packages stopped at 0.23 and 0.16).
  Auto sets nothing. An agent's own choices for those two categories are ignored; its other
  choices (the mode) still apply.
- Each session remembers the setup it started under. After a change, idle sessions end at once and
  a session in the middle of a turn finishes it and is replaced at the next message. The
  conversation stays.
- Agents are always hired onto the office's harness; `PATCH /agents/{id}` with another harness is
  refused with a line pointing to Settings. Saved agents on another harness move to the office's
  when the backend starts. An agent's state says why it is offline ("Add your Anthropic API key to
  use Claude Code. Open Settings, Agent harness.").

### How agents answer (backend `answers.py`)

Stored under `answers`: `words` (simple, technical), `length` (short, balanced, detailed), `steps`
and `thinking` (both on by default). `GET` / `PUT /settings/answers`.

ACP has no system prompt, so the words and length go in the first prompt of every session, after
who the agent is:

- Simple: write for someone who is not technical; leave out tool and function names, paths,
  commands, codes and ids unless the user must type or click them, or asks.
- Technical: paths, commands, code, ids and tool names are welcome.
- Short / Balanced / Detailed: how much to say, the answer first.
- Always: reply in the language the user writes in.

When the user changes them while a session runs, the next message to each agent starts with one
note ("The user changed how agents answer. From now on: …"), once. Steps and thinking only change
what the chat shows and tell the agent nothing.

### The same chat from every harness

The ACP mapping (`agents/session.py`) was hardened so every harness reads the same in the chat:

- Each tool step keeps the **kind** the harness gives it (read, edit, delete, move, search,
  execute, fetch...) for its icon. A step with no title is named by its kind ("Ran a command",
  "Read a file") or the tool's own name (OpenCode 2).
- A shell step's detail leads with its command (`$ ls -la`), then its output: the step's content,
  else its raw output (Codex sends output there). A code fence around the output is removed.
- An edit shows `path: +12 −3 lines` and counts the file as changed.
- Reply text that is a resource link becomes a Markdown link; empty chunks are skipped.
- A turn that ends without a full answer says so as a failed step: **Declined to answer**
  (refusal), **Reply cut short** (length limit), **Stopped after many steps**, or **No reply**
  (the harness ended the turn without a word or a step).

## Checked

- Backend: `tests/test_harness_setup.py` (defaults, the check reading models and efforts, model and
  effort reaching every agent and a running session being replaced, keys handed over and never
  shown, the account sign-in sending no key, bad choices refused), `tests/test_answers.py` (the
  style in the first prompt and once after a change, steps and thinking not told to agents, the
  mapping of untitled steps, raw output, edits and links, refusals and empty turns),
  `tests/test_agent_options.py` (an agent's own mode kept; model and effort refused per agent; no
  harness of its own).
- Web: `chatModel.test.ts` (steps and thinking hidden by the style, never a failure or live work),
  `harnessForm.test.ts` (the one-line summary).
- By hand against a backend with its own data folder: the four setup steps on the title screen
  with the real Claude Code (signed-in plan read), Settings' panels listing Fable 5.2, Opus 5.5 and
  Sonnet 5.5, the Chief answering through Claude Code with Low effort (thinking, a shell step with
  its command and output, the reply), and on the maintained adapter the Chief answering
  `claude-sonnet-5-5` with Sonnet 5.5 and High effort chosen.
- The maintained Claude adapter starts its sessions in its own "Auto" permission mode, where
  Claude Code decides most permissions itself, so Polly's approval cards appear less often than
  with the old adapter. An agent's mode can be changed in Setup., Setup in the chat, and steps hidden by the
  style.

## Later

- Codex, Gemini CLI, OpenCode, Goose and Hermes were not installed on the machine used to check
  this; their sign-in commands, key variables and model variables come from their docs.
- A one-click install for a missing harness (agentes.chat offers it for Claude Code and Codex).
- Live model lists from a provider (OpenRouter's public list) for API-key sign-ins.
- An activity line per turn with tokens used, from ACP's usage reports.

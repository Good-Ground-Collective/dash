# How Claude Code treats the Dash tools

Captured on 16 December 2026 with Claude Code 2.1.351 on macOS, for #983. A throwaway plugin had one stdio server built with `@modelcontextprotocol/server` 2.5.0 and the repository's Zod 4.6.7, with fake `ask_human` and `get_answer` tools, plus hooks that logged their input. Most cases ran on Sonnet 5.5. The redirect ran on Sonnet 5.5 and Opus 5.5.

The design holds. Four results need care: a failed start, plan mode, agents with a fixed tool list, and replies that aren't ready.

## Results

| Question                                            | Result                                                                                                                                                                                                                                                                     |
| --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Does `updatedInput` get the session to the server?  | Yes. The other fields arrived unchanged, and the hook's value replaced a wrong one from the model. It works whether or not the tool's schema declares the fields.                                                                                                          |
| What is `CLAUDE_CODE_SESSION_ID` in the server?     | Correct after startup, `--continue` and `--resume`. After `/clear` the same server keeps running with the old ID, while hooks report the new one. Compaction changes neither.                                                                                              |
| Are the tools there on the first turn?              | With a fast server, yes with either flag. With neither flag the agent has to load them through `ToolSearch`. With a 3 second start, only the server-level `alwaysLoad` worked. With an 8 second start, startup didn't wait, and the agent found the tools by `ToolSearch`. |
| Do agents follow the redirect?                      | Yes, 36 of 36: 12 prompts on Sonnet, 12 on Opus, and 12 on Sonnet with a reply that wasn't ready. Nobody tried `AskUserQuestion` again or asked in plain text.                                                                                                             |
| Do agents choose Dash without a redirect?           | On Opus, with a short SessionStart note and server instructions: 5 of the 5 questions asked. With neither: 0 of 6 (4 used `AskUserQuestion`, 2 asked in plain text).                                                                                                       |
| Does SessionStart context arrive?                   | Yes, at startup, on resume, after `/clear` and after compaction. Subagents don't get it, but they do get the server's instructions.                                                                                                                                        |
| Can subagents use the tools?                        | General-purpose ones can, in the foreground, in the background and nested. Hooks report the parent's `session_id` and the subagent's own `agent_id`. An agent type with its own `tools` list can't see them.                                                               |
| Does a hook's `allow` avoid the prompt?             | Yes, in the main agent, in subagents and in `dontAsk` mode. A person's `deny` or `ask` rule still wins. Plan mode still prompts (`claude -p` refuses), unless the tool is marked `readOnlyHint: true`.                                                                     |
| Is the server's parent the process in `CLAUDE_PID`? | Yes, also through a launcher that ends in `exec`. The server itself isn't given `CLAUDE_PID`, so it has to use its parent's process ID.                                                                                                                                    |
| What comes first, the install or the server?        | The server starts at about the same time as the SessionStart hook and doesn't wait for it. A launcher that waited for a 6 second install connected in the first session.                                                                                                   |
| Does a failed start affect later sessions?          | Yes. Claude Code skips the server for 15 minutes, in every session and folder. See below.                                                                                                                                                                                  |

## What to watch for

- **A failed start is remembered for 15 minutes.** The server was still skipped 5 and 10 minutes after one failure, although the install had finished, and it connected at 16. A new plugin version didn't clear it. Changing the server's entry in `.mcp.json` did. Reconnect in `/mcp` fixes the current session.
- **Claude Code gives up after 30 seconds.** It stops the server with SIGTERM, and that counts as a failed start too.
- **Agents stop when a reply isn't ready.** They checked `get_answer` once or twice, said they were waiting, and ended the turn. Nothing wakes them later, so `ask_human` has to tell them to start a background wait.
- **Plan mode still prompts.** A hook's `allow` isn't enough there, so mark every Dash tool `readOnlyHint: true`.
- **Agent types with their own `tools` list can't ask.** They have to return the question to the agent that started them.
- **The terminal calls a redirect a "hook error".** The reason is shown after it, and agents understood it.
- **`claude -p` doesn't offer `AskUserQuestion`,** so the redirect only matters in interactive sessions.
- **The question's fields must match `AskUserQuestion`.** The fake tool had no `multiSelect`. In the 24 runs with a ready reply, 21 sent the same questions word for word. Two of the three that changed were multi-select.

The redirect reason that worked:

> A mission is running, so questions go to Dash. Ask the same questions with mcp\_\_plugin_dash-heartbeats_dash\_\_ask_human, then collect the reply with get_answer. Do not retry AskUserQuestion.

## Payloads

Session IDs, agent IDs, tool use IDs and paths are made up. The fake server returned the same question ID every time, so give each capture its own before replaying several together. Nothing else in a payload was changed, except three values in `00-server-environment.json` marked `<removed>`.

| Folder                | What it holds                                                                                                                                                                  |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `redirect/`           | One Opus session: `AskUserQuestion` denied, then `ask_human` and `get_answer`. The last file is from Claude Code's own internal agent.                                         |
| `session-start/`      | SessionStart after `/clear`, compaction and resume, and the SessionEnd that comes before a `/clear`.                                                                           |
| `subagent/`           | A general-purpose subagent calling `ask_human`.                                                                                                                                |
| `permission-request/` | The prompt in plan mode. It has no `tool_use_id`.                                                                                                                              |
| `terminal-answer/`    | An `AskUserQuestion` answered in the terminal, one question by picking an option and one with free text, each as `PreToolUse` and `PostToolUse`. No multi-select was captured. |
| `wrong-session-id/`   | The server's environment, the model's wrong IDs, and the call the server received.                                                                                             |

# dash-heartbeats

A Claude Code plugin that reports every session to Dash. On each session event it runs [`@good-ground-collective/dash-hooks`](../../packages/hooks/README.md), which appends an `agent.heartbeat` line to the local outbox under `~/.local/state/dash/` and starts the relay that sends the outbox to Mission Control.

## Install

The package comes from GitHub Packages, which needs a token with `read:packages` in your user `~/.npmrc`, even though the package is public:

```sh
echo '//npm.pkg.github.com/:_authToken=<token>' >> ~/.npmrc
```

Then, in Claude Code:

```
/plugin marketplace add Good-Ground-Collective/dash
/plugin install dash-heartbeats@dash
```

## How it works

The plugin carries no code of its own. `package.json` pins a `dash-hooks` range (`^1.21.0`), and `scripts/dash-hooks.sh` installs it into the plugin's data directory (`${CLAUDE_PLUGIN_DATA}`) and runs it for every hook in `hooks/hooks.json`. `install.log` in the data directory records the latest install or refresh. Until the package is installed, or if an install fails, every hook does nothing and the session carries on.

Every install and refresh is staged, then swapped in whole, so a hook never runs from a half-written install:

- **Layout:** each install lives in its own directory under `installs/`, and a `current` symlink in the data directory points at the one in use. Every hook resolves `current` to the real install directory before it starts `dash-hooks`.
- **Staging:** a new install is built in `installs/.staging-*`, checked (the `dash-hooks` binary is there and its version is inside the pinned range), renamed into `installs/`, and only then does `current` flip to it, in a single atomic rename. Hooks from other sessions keep running from the previous install until the flip.
- **Interrupted or failed runs:** a refresh that fails, runs offline, or is killed at any point never touches `current`, so the previous install stays in use. Its leftover staging directory is removed by the next install or refresh.
- **Running relays:** the relay and metrics tee that `dash-hooks` starts keep running from the install directory they were started in, because they were started from its real path. A replaced install is therefore kept for 24 hours (`DASH_HOOKS_RETIRE_MINUTES`), which is long enough for an idle relay to exit, and removed by the next install or refresh after that.
- **Older flat installs:** installs from before staging keep `node_modules` and `package.json` directly in the data directory. They keep serving hooks until the first staged install replaces them, which starts in the background at the next session start, and are removed on the same 24-hour schedule.

On each `SessionStart` the launcher keeps that install current:

- **Out of range:** if the plugin's `package.json` changed, or the installed `dash-hooks` is missing or falls outside the pinned range (1.1.0 installed against `^1.21.0`, say), it stages a new install and the session waits a few seconds for it.
- **Daily refresh:** otherwise, at most once every 24 hours (`refresh.stamp` in the data directory records the last attempt), it stages the newest release in the pinned range in the background, so session start never waits.

So new 1.x releases reach existing installs on their own, with no plugin update. A 2.x release is outside the range and needs the pin raised in `package.json`, with `version` in `.claude-plugin/plugin.json` set to match so Claude Code picks the change up. A test in `packages/hooks` keeps the two in step.

## Waiting for answers from the Bash tool

The plugin's `bin/dash-hooks` is on the Bash tool's `PATH` while the plugin is enabled, so an agent can run `dash-hooks await <questionId>` (see the [package README](../../packages/hooks/README.md#waiting-for-an-answer-to-a-non-blocking-question)). Start it in the background with `run_in_background`, keep working, and when it exits read the output file named in the wake notification: the exit code says whether the question was answered (0), timed out (2), had a bad ID (3), was withdrawn or cancelled with no reply (4) or was refused before it reached the user (5), and the output file holds the `agent.answer`, which on exit 0 is the user's reply from Dash.

The same shim runs `dash-hooks away [on|off]` to read or set "I'm away" (see the [package README](../../packages/hooks/README.md#switching-im-away-from-the-command-line)); it passes every argument through, so no plugin change was needed for it.

Claude Code puts the plugin's `bin/` last on `PATH` and sets neither `CLAUDE_PLUGIN_ROOT` nor `CLAUDE_PLUGIN_DATA` for Bash commands, so the shim finds the install under `${CLAUDE_CONFIG_DIR:-~/.claude}/plugins/data/dash-heartbeats-*` and runs it, passing the exit code through. It shares its install lookup with `scripts/dash-hooks.sh` through `scripts/active-install.sh`. Unlike the hook launcher it reports a missing install with exit code 1 instead of doing nothing, because a waiter that exits quietly would wake the agent with no answer.

## Questions routed to Dash

The `PreToolUse` hook for `AskUserQuestion` can send the question to Dash and answer the tool from Dash's reply: always for an orchestrator session (`session.json` with `{"role": "orchestrator"}` in the session's mailbox folder), and for any other session only while "I'm away" is on. Because the hook then waits for a person, its `timeout` in `hooks/hooks.json` is 3600 seconds, and it withdraws the question a few seconds before that so the terminal dialog appears instead. Without either condition it only records the heartbeat. The rules are in the [package README](../../packages/hooks/README.md#sending-a-plain-askuserquestion-to-dash).

The same `PreToolUse` hook also answers calls of the Dash tools (`ask_human`, `get_answer` and `publish_artifact` from the plugin's `dash` server): it allows them without a permission prompt, though a person's own `deny` rule still wins, and adds the current session, agent and folder to the input so a question is filed under the right session after `/clear` and from a subagent. It does nothing else for those calls. See [Giving an agent tools to ask in Dash](../../packages/hooks/README.md#giving-an-agent-tools-to-ask-in-dash).

## Showing artifacts

The plugin ships the `dash-artifacts` skill (`skills/dash-artifacts/`), which Claude Code discovers on its own. It teaches an agent in any repository when a question is better asked with a mockup, diagram or comparison, which kind to publish (including `document` for long-form plans and briefs, where a person can comment on highlighted text), how to design for a 420 px column and a wide pane, and the mailbox path: `dash-hooks artifact` to publish, an `agent.question` 1.1 that lists the artifact and ties options to variants, and the `artifact.status` and `artifact.comment` files (pinned or text-anchored) that come back to the inbox. A minimal HTML template and a two-variant Choose example sit beside `SKILL.md`.

`skills/dash-artifacts/kit/` holds a preview copy of the stylesheet and bridge that the artifact origin injects into every frame, so an agent can open its page locally. It is generated from the origin's build, and a test in `apps/artifact-origin` and a CI check (`Check artifact kit preview`) fail when the copy drifts. The origin injects the real ones; the copy is never published.

## Updating from 1.1.0

Installs from before the launcher refreshed itself stay on `dash-hooks` 1.1.0 until the plugin itself is updated. In Claude Code, run:

```
/plugin marketplace update dash
/plugin update dash-heartbeats@dash
```

Then restart Claude Code. The next session reinstalls the current `dash-hooks`; after that, new 1.x releases arrive on their own.

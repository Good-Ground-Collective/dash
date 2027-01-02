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

The plugin carries no code of its own. `package.json` pins a `dash-hooks` range (`^1.46.0`), and `scripts/dash-hooks.sh` installs it into the plugin's data directory (`${CLAUDE_PLUGIN_DATA}`) and runs it for every hook in `hooks/hooks.json`. The tool server's launcher, `scripts/dash-mcp.sh`, installs it too when nothing else is (see [Tools for Dash](#tools-for-dash)); both use one staging, lock and swap in `scripts/plugin-install.sh`. `install.log` in the data directory records the latest install or refresh, and the line the tool launcher adds when its install fails or is not ready in time. The next install clears the file, that line included. Until the package is installed, or if an install fails, every hook does nothing and the session carries on.

Every install and refresh is staged, then swapped in whole, so a hook never runs from a half-written install:

- **Layout:** each install lives in its own directory under `installs/`, and a `current` symlink in the data directory points at the one in use. Every hook resolves `current` to the real install directory before it starts `dash-hooks`.
- **Staging:** a new install is built in `installs/.staging-*`, checked (the `dash-hooks` binary is there and its version is inside the pinned range), renamed into `installs/`, and only then does `current` flip to it, in a single atomic rename. Hooks from other sessions keep running from the previous install until the flip.
- **Interrupted or failed runs:** a refresh that fails, runs offline, or is killed at any point never touches `current`, so the previous install stays in use. Its leftover staging directory is removed by the next install or refresh.
- **One install at a time:** an install holds `install.lock` in the data directory, which names the process running it in `install.lock/owner`. A lock whose process has died is taken over at once, and any lock older than 10 minutes is taken over too, with or without a live owner, which covers a lock that names no process (an older plugin version's) and a reused process ID. A background install runs detached from whatever started it. If it is stopped with SIGTERM or SIGHUP it removes its staging directory and the lock, and otherwise it finishes by itself.
- **Running relays:** the relay and metrics tee that `dash-hooks` starts keep running from the install directory they were started in, because they were started from its real path. A replaced install is therefore kept for 24 hours (`DASH_HOOKS_RETIRE_MINUTES`), which is long enough for an idle relay to exit, and removed by the next install or refresh after that.
- **Older flat installs:** installs from before staging keep `node_modules` and `package.json` directly in the data directory. They keep serving hooks until the first staged install replaces them, which starts in the background at the next session start, and are removed on the same 24-hour schedule.

On each `SessionStart` the launcher keeps that install current:

- **Out of range:** if the plugin's `package.json` changed, or the installed `dash-hooks` is missing or falls outside the pinned range (1.1.0 installed against `^1.46.0`, say), it stages a new install and the session waits a few seconds for it. If another process is already installing, for instance the tool launcher after a plugin update, the hook waits for that install instead of giving up, so the session runs the new version. If an install is still needed once the other one is done, it runs in the background, so the session never waits for two installs, and the session runs what is installed. It waits at most 120 seconds (`DASH_HOOKS_LOCK_WAIT_SECONDS`), well inside the hook's 180 second limit, and then runs what is installed.
- **Daily refresh:** otherwise, at most once every 24 hours (`refresh.stamp` in the data directory records the last attempt), it stages the newest release in the pinned range in the background, so session start never waits.

Every other hook checks the pin too. When the installed `dash-hooks` is missing or below it, the hook starts an install in the background and carries on, never waiting for another install, so a session that missed its `SessionStart` install still gets one. It tries at most once every 5 minutes (`DASH_HOOKS_PIN_RETRY_MINUTES`; `pin-install.attempt` in the data directory records the last try), and a hook that finds an install below the pin adds a line to `hooks.log`.

An image that ships the plugin can put the install inside the plugin's own folder, in `node_modules` beside `package.json`, as the [bench sandbox image](../../README.md#release-pipeline) does. It is used when the data directory holds no install, and while it is in use the hooks install and refresh nothing: a new `dash-hooks` arrives with a new image.

So new 1.x releases reach existing installs on their own, with no plugin update. A 2.x release is outside the range and needs the pin raised in `package.json`, with `version` in `.claude-plugin/plugin.json` set to match so Claude Code picks the change up. A test in `packages/hooks` keeps the two in step.

## Waiting for answers from the Bash tool

The plugin's `bin/dash-hooks` is on the Bash tool's `PATH` while the plugin is enabled, so an agent can run `dash-hooks await <questionId>` (see the [package README](../../packages/hooks/README.md#waiting-for-an-answer-to-a-non-blocking-question)). Start it in the background with `run_in_background`, keep working, and when it exits read the output file named in the wake notification: the exit code says whether the question was answered (0), timed out (2), had a bad ID (3), was withdrawn or cancelled with no reply (4) or was refused before it reached the user (5), and the output file holds the `agent.answer`, which on exit 0 is the user's reply from Dash.

The same shim runs `dash-hooks away [on|off]` to read or set the "I'm away" flag, which no hook reads, so it does not change where questions or permission prompts go (see the [package README](../../packages/hooks/README.md#switching-im-away-from-the-command-line)); it passes every argument through, so no plugin change was needed for it.

Claude Code puts the plugin's `bin/` last on `PATH` and sets neither `CLAUDE_PLUGIN_ROOT` nor `CLAUDE_PLUGIN_DATA` for Bash commands, so the shim finds the install under `${CLAUDE_CONFIG_DIR:-~/.claude}/plugins/data/dash-heartbeats-*` and runs it, or else the install inside the plugin's own folder, passing the exit code through. It shares its install lookup with `scripts/dash-hooks.sh` and `scripts/dash-mcp.sh` through `scripts/active-install.sh`. Only those two scripts check the pin. Unlike the hook launcher it reports a missing install with exit code 1 instead of doing nothing, because a waiter that exits quietly would wake the agent with no answer.

## Tools for Dash

`.mcp.json` declares one tool server, `dash`, that Claude Code starts with every session. It runs `dash-hooks mcp` (see [Giving an agent tools to ask in Dash](../../packages/hooks/README.md#giving-an-agent-tools-to-ask-in-dash)), so an agent can use seven tools, each named with the prefix `mcp__plugin_dash-heartbeats_dash__`:

- `ask_human` asks the owner a question and returns at once.
- `get_answer` reads the reply.
- `publish_artifact` gives Dash a file to show, and waits up to 20 seconds for Dash's decision. The package README section named above also says which folders it may publish from.
- `remember` keeps a decision, problem, observation or handoff for the mission the session runs, and waits up to 10 seconds to say whether Dash saved it, refused it with a reason, or has not decided yet.
- `recall` reads the mission's notes from the copy the bench daemon keeps on the machine, without calling Dash. It says why it has none when the machine has no bench daemon, the session runs no mission or the bench has not fetched the notes yet.
- `add_service` asks the bench daemon to start a service beside a task's container, such as `postgres` (user `postgres`, password `dash`) or `redis` (no password), and waits up to 90 seconds for the host and port, a refusal with a reason, or neither yet. It is refused anywhere but in a task. The service is removed when the task ends or a chat pauses. The request stays on the machine, in the session's `services/` folder.
- `report_issue` files a problem or a suggested improvement about a tool, a skill, the sandbox or a repository, from any session, and waits up to 10 seconds to say whether Dash saved it, refused it with a reason, or has not decided yet. It adds the session, repository, task, container or host and `dash-hooks` version when they are known, never the working folder.

The server is marked `alwaysLoad`, which makes session startup wait for it. Startup only waits for a server that starts quickly. With a 3 second start the tools were there on the first turn. With an 8 second start Claude Code did not wait, and the agent found the tools through `ToolSearch`. So on a first install, or when the pin goes up, the tools may arrive a turn or two late. The server key has to stay `dash`, because the `PreToolUse` matcher names the tools after it.

The server starts through `scripts/dash-mcp.sh`, not the hook launcher, because a missing install must not look like a started server:

- **It installs when nothing else is.** It polls for an install inside the pinned range, for up to 25 seconds (`DASH_MCP_WAIT_SECONDS` shortens it, for tests; it takes a whole number from 0 to 25, and anything else means 25), because Claude Code stops a server that takes 30. If there is none, or the one it finds is below the pin, and no other process holds `install.lock`, it starts the install itself, so after a plugin update `/reload-plugins` or Reconnect in `/mcp` is enough, with no message sent and no new session. If another process is installing, it starts no second install and waits for that one. A ready install is started at once, with no install and no lock.
- **The install is its own process.** It runs detached, with no stdin, no stdout and no stderr of the server's, and writes to `install.log`, so npm never reads the client's messages and the server's pipes close when the server does. If Claude Code stops the server meanwhile, the install finishes by itself and a later start finds it, or, if the install itself is stopped, it removes its staging directory and the lock. An install killed outright leaves a lock whose process is gone, which the next install takes over.
- **The retry limit is not applied to it.** The 5 minute limit on hooks' installs exists so that a failing install is not retried on every hook event. A Reconnect is a person asking, so the launcher installs even if a hook tried a minute ago, and it neither reads nor writes `pin-install.attempt`.
- **It never starts an old install.** An install below the pin may be too old to have the tools, so the launcher waits for the new one to be swapped in.
- **It becomes the server.** Once an install is ready it replaces itself with `dash-hooks mcp` (`exec`), so Claude Code's signals and its parent process ID reach the server. Until then it reads nothing from stdin, so the client's first message is waiting for the server. It writes nothing to stdout except the server's own output, and its other messages go to stderr.
- **If the install fails or the wait runs out,** it exits 1 as soon as its own install has ended without a usable install, or after 25 seconds, printing to stderr, and adding to `install.log`, that the install failed or was not ready, where `install.log` is, and that Reconnect in `/mcp` tries the install again. Claude Code then skips the server for 15 minutes, in every session and folder, even after the install has finished; Reconnect in `/mcp` starts it at once in the current session.
- **Without `CLAUDE_PLUGIN_ROOT` or `CLAUDE_PLUGIN_DATA`,** which Claude Code gives a plugin's server, it exits 1 with a message saying both must be set.

If the server did not start, an agent looks once for the tools, then publishes with `dash-hooks artifact` and asks through the mailbox, which the `dash-artifacts` skill teaches. An agent type with its own tool list returns its question to the agent that started it.

## Questions routed to Dash

Every Claude Code session asks its questions in Dash whenever it can, with nothing to switch on. The `PreToolUse` hook for `AskUserQuestion` sends them there; the [package README](../../packages/hooks/README.md#sending-a-plain-askuserquestion-to-dash) has the rules and a table of the cases.

- **Turned away.** When the session's Dash tool server is running and mail can be delivered (configured and not refused, even while Dash is unreachable), the hook denies the call and tells the agent to ask with `ask_human`.
- **Without those.** An orchestrator session (`session.json` with `{"role": "orchestrator"}` in the session's mailbox folder) has its question held for Dash. Any other session gets the terminal dialog at once. A held question's `timeout` in `hooks/hooks.json` is 3600 seconds, and the hook withdraws it a few seconds before that so the terminal dialog appears instead.

Permission prompts go to Dash from every session a person attends, when mail can be delivered, with or without the tool server. Unattended runs (`claude -p` and SDK-style runs) and bench task sessions are not sent, and over-long input and Bash calls with the sandbox off stay in the terminal. In the main session the prompt is in Dash and the terminal together, and the first answer wins. A background subagent's prompt is only in Dash for up to 15 minutes, then in the terminal. See [Answering a Claude Code permission prompt from Dash](../../packages/hooks/README.md#answering-a-claude-code-permission-prompt-from-dash).

The same `PreToolUse` hook also answers calls of the Dash tools (`ask_human`, `get_answer`, `publish_artifact`, `remember`, `recall`, `add_service` and `report_issue` from the plugin's `dash` server): it allows them without a permission prompt, though a person's own `deny` rule still wins, and adds the current session, agent, agent type and folder to the input so a question is filed under the right session after `/clear` and from a subagent. It does nothing else for those calls. See [Giving an agent tools to ask in Dash](../../packages/hooks/README.md#giving-an-agent-tools-to-ask-in-dash).

On every `SessionStart` (start, resume, `/clear` and compaction), the same hook gives Claude Code a short note about the Dash tools. In every session it says to ask with `ask_human` instead of `AskUserQuestion`, if the Dash tools are available. When the flight-rules plugin is enabled, the note adds that the same holds for its missions. Codex gets no note. See [Telling a session about the Dash tools](../../packages/hooks/README.md#telling-a-session-about-the-dash-tools).

## Showing artifacts

The plugin ships the `dash-artifacts` skill (`skills/dash-artifacts/`), which Claude Code discovers on its own. It teaches an agent in any repository when a question is better asked with a mockup, diagram or comparison, which kind to publish (including `document` for long-form plans and briefs, where a person can comment on highlighted text), how to design for a 420 px column and a wide pane, and how to ask: `publish_artifact` to publish, or `dash-hooks artifact` where the tool is missing, then `ask_human` with the artifact listed and options tied to variants, or, where the tools are missing, the mailbox path with a hand-written `agent.question` 1.1. The `artifact.status` and `artifact.comment` files (pinned or text-anchored) come back to the inbox either way. A minimal HTML template and a two-variant Choose example sit beside `SKILL.md`.

`skills/dash-artifacts/kit/` holds a preview copy of the stylesheet and bridge that the artifact origin injects into every frame, so an agent can open its page locally. It is generated from the origin's build, and a test in `apps/artifact-origin` and a CI check (`Check artifact kit preview`) fail when the copy drifts. The origin injects the real ones; the copy is never published.

## Updating from 1.1.0

Installs from before the launcher refreshed itself stay on `dash-hooks` 1.1.0 until the plugin itself is updated. In Claude Code, run:

```
/plugin marketplace update dash
/plugin update dash-heartbeats@dash
```

Then restart Claude Code. The next session reinstalls the current `dash-hooks`; after that, new 1.x releases arrive on their own.

# @good-ground-collective/dash-hooks

Claude Code and Codex hooks that turn session events into [`agent.heartbeat`](../standards/README.md#agent-heartbeats) messages and append them to a local outbox. A relay sends the outbox to Mission Control later, so a heartbeat survives Mission Control restarting or the laptop going offline.

The package has six commands. `dash-hooks <event>` reads the hook payload Claude Code writes to stdin. It never fails the session: whatever goes wrong, it prints nothing, exits 0 and writes the error to a log file. `dash-hooks relay` sends the outbox to Mission Control; the hooks start it in the background (see [Sending the outbox to Mission Control](#sending-the-outbox-to-mission-control)). `dash-hooks tee` forwards Claude Code's OpenTelemetry metrics to Dash and any other collector (see [Sending token and cost usage](#sending-token-and-cost-usage-to-mission-control)). `dash-hooks away [on|off]` shows or sets "I'm away" (see [Switching "I'm away" from the command line](#switching-im-away-from-the-command-line)). `dash-hooks await` is described under [Waiting for an answer](#waiting-for-an-answer-to-a-non-blocking-question). `dash-hooks artifact` is described under [Handing Dash a mockup](#handing-dash-a-mockup). `dash-hooks --help` lists them all.

## Install

The easiest way is the `dash-heartbeats` Claude Code plugin in this repository, which installs this package and registers every hook. See [`plugins/dash-heartbeats`](../../plugins/dash-heartbeats/README.md).

To install the package yourself, it is published to GitHub Packages, which needs a token with `read:packages` even though the package is public:

```sh
echo '@good-ground-collective:registry=https://npm.pkg.github.com' >> ~/.npmrc
echo '//npm.pkg.github.com/:_authToken=<token>' >> ~/.npmrc
npm install --global @good-ground-collective/dash-hooks
```

Then copy the `hooks` object from [`hooks/hooks.json`](hooks/hooks.json) (also exported as `@good-ground-collective/dash-hooks/hooks.json`) into `~/.claude/settings.json`. It runs `dash-hooks` from your `PATH`.

### Upgrading

After upgrading `dash-hooks`, stop any relay that is still running, or restart the machine. A relay keeps running the version it started with, and a relay from before the lock-directory scheme can't take the new per-session locks: it re-sends its current batch, never saves its cursor and never exits, and while it runs the hooks won't start a new one. To stop it, run `kill "$(cat ~/.local/state/dash/relay.pid)"` (use your `DASH_STATE_DIR` or `$XDG_STATE_HOME/dash` if you set one). The next hook starts a relay from the new version.

## Using it with Codex

`dash-hooks` also runs under the Codex CLI. The harness is named by the `--harness claude-code|codex` flag and is never guessed from the payload; without the flag it is `claude-code`, so existing installs keep working. Each heartbeat records its harness in `harness`, which Mission Control stores and the Agents page shows as a label next to the session. A `--harness` value `dash-hooks` doesn't know writes nothing and logs why.

Codex hooks use the same event names and payload fields as Claude Code, so the mapping below is shared. [`hooks/codex-hooks.json`](hooks/codex-hooks.json) (also exported as `@good-ground-collective/dash-hooks/codex-hooks.json`) registers every event Codex sends that Claude Code's config handles, plus `PermissionRequest`, each passing `--harness codex`. Codex has no `Notification` or `StopFailure` event.

Install the package as above, then enable the hooks one of two ways:

- **User-level `hooks.json`.** Copy the `hooks` object of `codex-hooks.json` into `~/.codex/hooks.json`. It runs `dash-hooks` from your `PATH`.
- **As a plugin.** Put `codex-hooks.json` at `hooks/hooks.json` in a Codex plugin (a directory with a `.codex-plugin/plugin.json`), and install the plugin. The hook commands are plain `dash-hooks …` strings, so the package still has to be on `PATH`.

Codex asks you to trust each new hook before it runs; approve them in the `/hooks` review, or in a `codex exec` run pass `--dangerously-bypass-hook-trust`.

Codex's tool calls reach the same heartbeats, with these differences:

| Codex event                                                                          | Heartbeat                                                                                                                                                                                                                                      |
| ------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PreToolUse` on `request_user_input`                                                 | `question`, mapped like `AskUserQuestion`. The tool blocks, so its own `PostToolUse` (or the next prompt) answers it. Codex offers it only in Plan mode, or with `tools.experimental_request_user_input.enabled`, and only on the root thread. |
| `PreToolUse` on `request_user_input_async`                                           | `question`, with each question's `title` as its text and its string options as labels; it stays open until the next prompt (see below).                                                                                                        |
| `PermissionRequest`                                                                  | `question`, with the request's `description` as the text, else the tool and its command. The next tool call finishing clears it, as with a Claude Code permission prompt.                                                                      |
| `SubagentStart`, `SubagentStop`, `Stop`, `SessionStart`, `SessionEnd`, `PostToolUse` | The same event mapping as Claude Code. Codex `spawn_agent` background children are not currently tracked for `waiting` status.                                                                                                                 |

A `request_user_input_async` question returns at once, so its instant `PostToolUse` and the `Stop` that follows leave it open. A later `PermissionRequest`, blocking question or tool result does not close it: those heartbeats show while the turn runs, and the `Stop` that ends the turn raises the open question again instead of `complete`. A `resume` session start doesn't close it either: the start's heartbeat reports the open question instead of `complete` (a `compact` start reports `working`, and the turn's `Stop` raises the question). Only the next prompt, the start of a new session (`startup` or `clear`, not `resume` or `compact`), a session end, a failed turn, or the stop of the subagent that asked clears it.

A live capture of Codex CLI 0.171 showed `PreToolUse` fires for both question tools, so no transcript fallback is needed to raise the question. The captured payloads are the fixtures under `src/__tests__/fixtures/codex/`. When a `Stop` payload carries no `last_assistant_message`, the summary comes from the Codex rollout (`rollout-*.jsonl` under `~/.codex/sessions/`): its last assistant message, or the turn's `last_agent_message`. A rollout in a format the reader doesn't know leaves `summary` out.

Codex runs hooks inline, so unlike the Claude Code config the `PostToolUse` hook isn't asynchronous and adds its roughly 50 ms to each tool call.

## What each event writes

| Claude Code event                                  | Heartbeat                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `SessionStart`                                     | `complete`, the session's first heartbeat: idle until a prompt arrives. After a compaction, which can happen mid-turn, `working`. The model it reports is carried on the main agent's later heartbeats.                                                                                                                                                                                                                                                                                                                                                                        |
| `UserPromptSubmit`                                 | `working`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `PreToolUse` on `AskUserQuestion`                  | `question`, with the question and its options copied verbatim. When it asks several questions at once, their texts are joined and the options left out.                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `PostToolUse`                                      | `working`, as a liveness heartbeat: at most one a minute per session while the agent is already working, so a long run of tool calls doesn't look silent. The answer to an AskUserQuestion sends one while that question is still the open one.                                                                                                                                                                                                                                                                                                                                |
| `Notification`: permission prompt, MCP elicitation | `question`, with the notification text as the question                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `Notification`: idle prompt                        | Nothing. `Stop` already said the turn is complete.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `Stop`                                             | `complete`, with the last assistant message as `summary`, from the hook input or else the transcript. A transcript that can't be read leaves `summary` out. Claude Code's `background_tasks` list decides when it is present: non-empty is `waiting` (shell commands, monitors, subagents), and empty is `complete` even if a subagent the main agent launched never reported finishing, which is then forgotten. Only when the list is absent does a subagent the main agent launched in the background that is still running make it `waiting`. Scheduled crons don't count. |
| `StopFailure`                                      | `error`, with Claude Code's error type as `error.kind`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `SubagentStart`, `SubagentStop`                    | `working` and `complete` for the subagent, under the parent's `sessionId` with the subagent's `agentId` and type. A subagent that stops while a subagent it launched in the background is still running is `waiting` instead, and reports `complete` when it stops again with nothing outstanding. A stop for a subagent whose start wasn't seen writes nothing, such as Claude Code's own internal agents, unless a recorded launch named it as a child: that stop is recorded, so its launcher can complete.                                                                 |
| `SessionEnd`                                       | `complete`, the session's last heartbeat                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |

A liveness heartbeat never follows a `complete`, `failed` or `error` turn, since a late tool hook is out of order there, but a late tool hook that is not a background launch can move a `waiting` agent back to `working`, even while a child still runs: Claude Code documents no resume event for the main agent, so a tool call is the only sign that waiting work woke it, and that trade-off is kept. A background launch arriving while its launcher is `waiting` on a running child keeps it `waiting`. A liveness heartbeat also never replaces an AskUserQuestion that is still waiting for its answer, even when a tool running alongside it finishes first. `PostToolUse` runs in the background, so an AskUserQuestion's answer can arrive after a newer question or after `Stop`; it is dropped then, rather than marking the agent busy again.

An agent's background children are learned from `PostToolUse` on the `Agent` tool (`Task` in older Claude Code versions) when its response says the launch was asynchronous: the launching agent's ID and the child's ID are the only parent link Claude Code reports. A child counts as running until its own status is `complete`, `failed` or `error`, including before its own start is seen. `PostToolUse` runs in the background, so a launch can be recorded after its launcher already reported `complete`; the launcher then moves to `waiting`, unless the session has ended. Background shell commands a subagent starts have no completion signal Claude Code attributes to that subagent, so they don't hold it in `waiting`. A launching subagent that Claude Code does not run again after its child finishes stays `waiting`: Claude Code normally resumes it with a task notification, which fires another `SubagentStop`, but the hooks reference doesn't guarantee it, and a `waiting` agent that stays silent is left to the watchdog, which marks it stale after 30 minutes and lost after 2 hours (a working agent is marked after 10 and 30 minutes).

Every heartbeat also carries the working directory, the repository and branch read from `.git` (without starting `git`), and the hostname.

## Where it writes

Everything lives under `$XDG_STATE_HOME/dash/`, falling back to `~/.local/state/dash/`. Set `DASH_STATE_DIR` to use another directory. Both variables are ignored unless they hold an absolute path, so `DASH_STATE_DIR=./state` leaves the hooks writing to the default directory.

| Path                        | What it holds                                                                                                                                               |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `outbox/<sessionId>.jsonl`  | One heartbeat per line, each under 4 KB and checked against the standards schema before it is written. The relay reads these files.                         |
| `sessions/<sessionId>.json` | The session's next `seq`, its agents' last statuses, the background subagents each agent launched that haven't finished, its model and whether it has ended |
| `missions/<sessionId>.json` | The mission scope a session is running, if any; see [Mission scope records](#mission-scope-records)                                                         |
| `hooks.log`                 | Anything that went wrong, moved to `hooks.log.1` once it passes 1 MB                                                                                        |

A parent agent and its subagents run hooks as separate processes at the same moment, and they share one `seq` counter. Each heartbeat takes a per-session lock, reads the counter, appends its line and writes the counter back before releasing it, so no two heartbeats share a `seq` and lines land in `seq` order. The lock is a directory beside the counter holding numbered leases: a process takes it by creating the next number with `O_EXCL`, lets go by adding a `.released` file beside its own lease, and takes over a lease older than 2 seconds, left by a hook that was killed. No process moves or deletes a lease that might be another's, so a waiter acting late on a stale lock it saw can't release a lock someone else holds or leave one nobody owns. A lock file left by an earlier version (a regular file where the directory goes) is waited on until it is older than 2 seconds, then removed. A resumed session keeps its session ID and continues from its counter. If the counter file is lost, or lags behind the outbox because a hook was killed after appending its line, the next heartbeat continues after the highest `seq` in the outbox file.

A heartbeat that would pass 4 KB once encoded loses detail step by step until it fits: text is shortened, option descriptions are dropped and labels shortened (keeping the first 5 options), text is shortened further, then options and the workspace are dropped, and finally text is cut to its shortest. Text is trimmed by `String.length`, keeping the start and ending with `…`.

On `SessionStart` the hooks delete outbox files nobody has written to for 7 days (`DASH_OUTBOX_RETENTION_DAYS` changes it) and counter files after 180 days, along with any lock directory (or earlier version's lock file) or temporary file a killed hook left beside them.

## Mission scope records

A session that runs a flight-rules mission has a record naming the mission's scope, so a forwarder knows which epic or initiative to report on and where to ask. flight-rules writes nothing for Dash: the hooks learn the scope from the command they already see. The record is the contract both forwarders (the relay and the bench daemon) read, one file per session:

`missions/<sessionId>.json`, under the state directory, mode `0600`.

```json
{
  "sessionId": "3b7e9f20-5c4a-4d1e-8a6b-2f9c0d1e3a4b",
  "harness": "claude-code",
  "kind": "epic",
  "id": "662",
  "cwd": "/Users/dev/dash",
  "repository": "Good-Ground-Collective/dash",
  "startedAt": "2026-12-05T10:00:00.000Z"
}
```

| Field        | Meaning                                                                                                                                                                                                                                                                                                                                                         |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sessionId`  | The session that started the mission. The file name is the session ID with anything outside letters, digits, `_` and `-` replaced by `_`.                                                                                                                                                                                                                       |
| `harness`    | `claude-code` or `codex`.                                                                                                                                                                                                                                                                                                                                       |
| `kind`       | `epic` or `initiative`.                                                                                                                                                                                                                                                                                                                                         |
| `id`         | The epic or initiative ID exactly as typed in the command.                                                                                                                                                                                                                                                                                                      |
| `cwd`        | The directory the start ran in: the session's working directory moved by the single leading `cd <dir> &&` if there is one (`cd -`, a bare `cd` and variable targets leave it at the session's directory). A forwarder runs `flight-rules mission status <kind> <id>` here, because flight-rules reads its tracker configuration from the repository it runs in. |
| `repository` | `owner/name` of the `origin` remote of `cwd`, read as for heartbeats. Left out when `cwd` is not a checkout with an `origin`. Mission Control matches a snapshot to an objective by `repository` plus scope.                                                                                                                                                    |
| `startedAt`  | When the hook saw the start command, as an ISO 8601 timestamp.                                                                                                                                                                                                                                                                                                  |

The record is written when a `PostToolUse` event for a `Bash` call ran `flight-rules mission start epic <id>` or `flight-rules mission start initiative <id>`, whether as `flight-rules`, a path ending in `/flight-rules`, `npx` or `pnpm dlx` of `@good-ground-collective/flight-rules`. Run `flight-rules mission start` and `stop` as their own Bash command, optionally after one `cd <dir> &&`: the hooks read a command as a mission command only when it is exactly that. Anything else is ignored and leaves the record as it was: a second `&&`, `;`, `||`, `|`, `&`, a newline, a `#` comment (including an unquoted `#` in an ID), a heredoc or other `<<`, a subshell, `$(…)` or backticks. A command whose tool response shows a non-zero exit code (`exit_code` or `exitCode`) or an error flag (`is_error` or `isError`) is ignored too. Starting another mission in the same session replaces the record. `flight-rules mission stop` and the session's `SessionEnd` remove it. `flight-rules mission status` writes nothing, and neither does anything a subagent runs, since its payload carries an `agent_id`. This reading of commands is a stopgap: flight-rules#391, a per-session mission marker written by flight-rules itself, is the durable source the hooks will read later.

A file is written to a dot-prefixed temporary name and renamed into place, so a reader never sees half a record: read only files ending in `.json` that do not start with a dot, and skip one that does not parse. A record that cannot be written is logged to `hooks.log` and the hook carries on.

## Sending the outbox to Mission Control

`dash-hooks relay` sends the outbox to Mission Control's batch ingest route (`POST /api/agents/<reporterName>/heartbeats/batch`), up to 100 heartbeats a request, in `seq` order within each session. There is nothing to install for it: after a hook writes a heartbeat, it starts a detached relay if none is running. The relay exits once every outbox is delivered and nothing new has arrived for 30 seconds (`DASH_RELAY_IDLE_MS` changes it), and the next hook starts another. It looks for new lines once a second; `DASH_RELAY_POLL_MS` changes that.

It needs Dash's API URL, a service account key with `heartbeat:write`, and the agent name that key reports as. Put them in `$XDG_CONFIG_HOME/dash/hooks.json` (by default `~/.config/dash/hooks.json`), readable only by you:

```json
{
  "apiUrl": "https://dash.example.com",
  "apiKey": "dash_live_…",
  "reporterName": "seth-laptop"
}
```

```sh
chmod 600 ~/.config/dash/hooks.json
```

`DASH_API_URL`, `DASH_API_KEY` and `DASH_REPORTER_NAME` override the file field by field. With neither, the hooks start no relay. The relay refuses a file that group or others can read, and it never writes the key to its log.

### Mission Control moved to `https://dash.doublel.studio/mc`

Mission Control used to answer at `https://api.dash.doublel.studio` and now answers under the web app's host, at `https://dash.doublel.studio/mc`. The old host stops answering at the cutover, so `dash-hooks` follows the move for you: when `apiUrl` (from `hooks.json` or `DASH_API_URL`) is exactly `https://api.dash.doublel.studio`, with or without a trailing slash, the background relay, the metrics tee and `dash-hooks away` ask `https://dash.doublel.studio/mc/healthz` first. Before the cutover that address belongs to the web app and answers 404, so the old URL stays in use. After it, the address answers with Mission Control's health JSON and every request goes under `https://dash.doublel.studio/mc`.

- **Other URLs are never touched.** Any `apiUrl` other than exactly the old origin is used as written and is never probed.
- **Nothing is rewritten.** The choice is cached in `api-base.json` in the state directory, beside `hooks.log`, and it is ignored if `apiUrl` changes. `hooks.json` is never written. A switch adds one line to `hooks.log` suggesting you set `apiUrl` to `https://dash.doublel.studio/mc`; do that when convenient. To go back to the configured address, for example if the move is rolled back, delete `api-base.json` from the state directory or set `apiUrl` to the address you want.
- **The hook command stays offline.** Claude Code waits on each hook, so the hook command never makes this request. Only the relay, the tee and `dash-hooks away` do.
- **A running relay or tee recovers on its own.** When a request to the old origin fails to connect, including a TLS failure, it asks again, at most once a minute, and switches as soon as the new address answers. The request that failed is retried as for any outage.
- **The key is never sent to the probe.** It is a plain request with no `Authorization` header.

How it behaves:

- **Acknowledged means answered.** After each batch, the relay moves the session's cursor in `relay/<sessionId>.json` past every line Mission Control answered for, whether `created`, `duplicate` or `invalid`. A line it rejects as `invalid`, or one that isn't JSON, is written to `relay.log` and passed over so it can't hold up the rest. A line still being written is left for the next read.
- **Resending is safe.** A relay killed between sending a batch and saving its cursor sends that batch again, and Mission Control answers `duplicate` for anything it already stored under `(sessionId, seq)`.
- **Outages.** While Mission Control is unreachable or answering 5xx, the relay keeps the heartbeats in the outbox and retries, waiting twice as long after each failure, up to 5 minutes. It logs the first failure in a row, not every retry. It never drops a heartbeat itself; the outbox retention above is the only thing that does.
- **A refused key stops it.** On a 401 or 403 it logs why, writes `relay-halted.json`, and exits. Hooks start no relay for that key, URL and reporter name again until one of them changes, or until you delete `relay-halted.json` after fixing the key's account in Dash.
- **One at a time.** `relay.pid` holds the running relay's process ID. A relay that finds a live one exits at once, and one that finds a dead one takes over.
- **The bench daemon is the only sender on a bench.** Where the bench daemon's service is installed, `bench-daemon install` writes `bench-daemon.json` in the state directory, naming the service file, and `bench-daemon uninstall` removes it. While that file names a service file that exists, the relay neither starts nor keeps sending, even while the daemon is stopped: heartbeats wait in the outbox and the daemon, restarted by launchd or systemd, sends them in order with the bench's key. A marker whose service file is gone, or that can't be read, doesn't count, so a daemon removed by hand never strands heartbeats. Mission Control keys a session by the key that reports it, so one sender per bench keeps a session from showing up twice. This replaces the earlier rule that the relay works as before when the daemon stops, by decision on 2026-11-30. Whether the hooks may send is decided in one place, `RelayPermission.mayRelay`, which both the launcher and the relay consult.
- **Handing over.** A relay already running when the service is installed notices `bench-daemon.json` on its next poll, finishes and saves the batch in flight, and exits. A daemon started by hand (no service installed) writes its process ID to `relay.takeover` while it waits for the relay to let go of `relay.pid`; the relay stops the same way, within one poll (a second, or the retry wait while Mission Control is unreachable, at most 5 minutes), however busy the outbox is. Neither side drops or repeats a heartbeat, because the cursor is saved before the relay exits and the daemon reads the same `relay/<sessionId>.json` cursors. A relay from before this version doesn't look for these files and hands over once it has been idle for 30 seconds; restart it as described under upgrading.
- **While the daemon runs.** It writes its own process ID to `relay.pid` for as long as it runs and writes it again on every poll, so hooks see a live holder and start no relay, and a relay started by hand exits at once.
- **Housekeeping.** Once a session has ended (its last heartbeat came from `SessionEnd`) and its outbox is fully delivered, the relay deletes the outbox and its cursor. A session resumed later starts a new outbox file and carries on from its `seq` counter.

| Path                        | What it holds                                                          |
| --------------------------- | ---------------------------------------------------------------------- |
| `relay/<sessionId>.json`    | How far Mission Control has acknowledged the session's outbox          |
| `relay-open-questions.json` | Questions delivered and not yet answered, which keep the relay running |
| `away.json`                 | The owner's "I'm away" flag as Mission Control last reported it        |
| `relay.pid`                 | The process ID of whatever is sending: a relay or the bench daemon     |
| `relay.takeover`            | The process ID of a bench daemon waiting for the relay to let go       |
| `bench-daemon.json`         | Written by `bench-daemon install`; the daemon is the only sender       |
| `relay-halted.json`         | A fingerprint of the configuration Mission Control refused             |
| `relay.log`                 | What went wrong while relaying, moved to `relay.log.1` past 1 MB       |

### Sending mailbox envelopes

The same relay also carries the session mailbox's outbound messages, such as an `agent.question`, to Mission Control's mailbox route (`POST /api/agents/<reporterName>/mailbox`, body `{"messages": [...]}`) with the same key. The delivery semantics are deliberately simple, so another sender, such as the bench daemon, can mirror them exactly:

- **What is scanned.** Each pass lists `<mailbox root>/<session>/outbox/*.json` for every session folder, where the mailbox root is the standards package's `SessionMailbox.root` (`$AGENTIC_STATE_DIR`, else `$XDG_STATE_HOME/agentic`, else `~/.local/state/agentic`). Names starting with `.` and names not ending `.json` are ignored: writers build a file under a dot-name and rename it into place, so a listed file is complete. Files are taken in order of session folder name, then file name. One file holds one envelope.
- **Batching.** The files are read and posted at most 100 envelopes to a request, in that order, one request after another.
- **Which results delete the file.** Mission Control answers one result per envelope, in order. `created`, `duplicate` and `invalid` each delete that envelope's file, after Mission Control has answered for it; `invalid` first writes the reason (`malformed`, `unknown-kind`, `not-yet-supported` or `id-in-use`) and its issues to `relay.log`. Nothing is deleted before the answer arrives, so a relay killed mid-request sends the batch again and Mission Control answers `duplicate`.
- **What keeps files.** A network error, a timeout, a 5xx, a reply that isn't one result per envelope or any other non-2xx status leaves every file of the batch in place. The relay backs off exactly as for heartbeats (twice as long after each failure, 1 second up to 5 minutes, logging the first failure in a row) and tries again. Mailbox delivery, including fetching answers, keeps a backoff of its own: while Mission Control rejects only the mailbox routes, heartbeats go out at the normal poll pace and the relay stays running to retry the mailbox. A 401 or 403 halts the relay as it does for heartbeats and keeps every file.
- **Oversized envelopes.** A 413 means a request body is over Mission Control's size limit. The sender doesn't know that limit and doesn't measure envelopes; it sends the batch again one envelope at a time. Envelopes Mission Control takes are handled as above, and an envelope that still gets a 413 on its own is set aside exactly like a file that can't be read: renamed to `.<name>.bad` and logged to `relay.log`, never sent again, with the same fallback if the rename fails. The envelopes batched with it are not held up. A failure other than a 413 during the one-at-a-time sends keeps the remaining files and backs off as above.
- **Bad files.** A file that isn't valid JSON, or that can't be read for any reason but having vanished (`ENOENT` is skipped silently), such as a directory named `q.json` or a permission error, is never sent and never retried: it is renamed in place to `.<name>.bad` (`q-1.json` becomes `.q-1.json.bad`), which the scan ignores, and the move is logged to `relay.log`. If the rename itself fails, the failure is logged once and the sender ignores that file, for both sending and its is-anything-waiting check, until it restarts, so a lasting fault can't keep a sender alive forever; a new relay process tries it again. A file that is JSON but not a valid envelope is Mission Control's to judge and ends as `invalid` above.
- **Starting.** After any hook runs, `dash-hooks` starts the relay if it is configured and not halted and any outbox file is waiting, whether or not the hook wrote a heartbeat. A running relay's check that it is finished, before it exits, counts waiting mailbox files as undelivered. The relay's idle timer restarts whenever it sends, deletes or sets aside a file.
- **One sender per machine.** Mailbox delivery runs inside the heartbeat relay, under its `relay.pid` lock, and stops the same way: `RelayPermission.mayRelay` is false while the bench daemon's service is installed, so the relay neither starts nor keeps sending, and the files wait for the daemon.
- **Pruning.** On `SessionStart` the hooks prune a session folder under the mailbox root once nothing in it (the folder, every subfolder such as `outbox/` and `inbox/`, and every file, `.bad` files included) has been modified for 7 days, the same retention as the heartbeat outbox (`DASH_OUTBOX_RETENTION_DAYS`). Writers hold no lock, so nothing is removed recursively: (1) scan the folder, listing its files and subfolders, and go on only if the newest mtime is older than the cutoff; a folder that can't be read completely is kept. (2) Delete only the listed files, each re-statted immediately before its unlink and skipped if it is no longer older than the cutoff; a file already gone is fine. (3) `rmdir` (non-recursive) the subfolders deepest first, then the session folder; ENOTEMPTY, EEXIST or ENOENT keeps that folder and is not a failure, and the session folder is then not reported removed. A writer that publishes after the scan keeps its file. Residual edge: a writer whose folder was `rmdir`'d between its `mkdir` and its `rename` gets an error rather than a silent loss.

### Bringing answers back and caching "I'm away"

Where the bench daemon is not the sender, the relay also carries answers given in Dash back to the agent that asked, and keeps the owner's "I'm away" flag where the hooks can read it. Both use the same key, `Authorization: Bearer` header, URL and reporter name as the mailbox route, and the semantics below are exact so another sender, such as the bench daemon, can mirror them.

- **Open questions.** A question is open locally once the sender has delivered its `agent.question` envelope, meaning Mission Control answered `created` or `duplicate` for it (never `invalid`), and stays open until its answer has been written (or found not deliverable, see below), at which point it moves to the pending-acknowledgement set, or the agent's own `agent.answer` for it (`payload.questionId`) is delivered the same way. Only envelopes whose `id` (question) or `payload.questionId` (answer) is a UUID are tracked. The set is saved before the envelope files are deleted, in `relay-open-questions.json` in the state directory, as `{"questionIds": ["<uuid>", ...], "pendingAckIds": ["<uuid>", ...], "openedAtMs": {"<uuid>": <epoch ms>}}` (`pendingAckIds` is described under acknowledgement; a file without it loads with none pending; a question without an `openedAtMs` entry counts as opened when the file was loaded, and that time is saved), replaced atomically through a temporary file and a rename and written only when it changed. It is read again each time a sender starts, and a missing or damaged file means no question is open. It is deliberately not a file under `relay/`, whose JSON files are session cursors that the relay deletes when no outbox matches them.
- **Cadence.** On a pass while at least one question is open, and at least 2 seconds (`answerPollMs` in the relay configuration) after the last fetch, the sender calls `GET /api/agents/<reporterName>/mailbox/answers`. Whether or not a question is open, at least 10 seconds (`presencePollMs`) after the last presence request it calls `GET /api/agents/<reporterName>/presence`. Neither interval is shorter than a pass, so with the default 1 second poll they are about 2 and 10 seconds. Answers come after the outbox and mailbox are delivered within the same pass.
- **Answers.** The response is `{"answers": [...]}`, the stored `agent.answer` envelopes, oldest first, at most 100; fetching marks nothing. Each element is validated with the standards package's `agent.answer` schema and written to `<mailbox root>/<session>/inbox/<questionId>.answer.json` (`SessionMailbox.answerFile`), the file `dash-hooks await` reads: the validated envelope as JSON, built under a dot-name in the same folder (`.<questionId>.answer.json.<pid>.tmp`) with mode 0600 and then renamed into place, so a reader never sees a partial file. The inbox folder is created as needed. The content is data: the sender never interprets or runs it.
- **Idempotent and acknowledged after the rename.** Delivery is at least once. When the answer file already exists, the sender writes nothing and treats the answer as written; an answer fetched again after a crash between its write and its acknowledgement is therefore written once, or written again identically if the agent has already read and deleted the file. Only after the rename has succeeded does the sender move the question from `questionIds` to `pendingAckIds` and save the file, and only then post the acknowledgement. The same applies to an answer whose session is gone and to an invalid one that names its question. The sender posts every id in `pendingAckIds`, at the start of each answer poll before fetching (so a failed fetch does not prevent it) and again after writing new answers, in batches of at most 100, to `POST /api/agents/<reporterName>/mailbox/answers/ack` as `{"questionIds": ["<uuid>", ...]}` (1 to 100; `payload.questionId`). Mission Control answers `{"delivered": [...], "ignoredIds": [...]}`, and an id it already acknowledged comes back in `ignoredIds`, which is not an error. Every id Mission Control returns in `delivered` or `ignoredIds` is removed from `pendingAckIds` and the file is saved; if the call fails the ids stay pending, the error is handled as below, and the acknowledgement is repeated on the next poll even when there is nothing to fetch (a lost reply or a crash after Mission Control accepted it would otherwise leave the id forever, since Mission Control no longer hands over delivered answers). A file that could not be written is logged, left unacknowledged and fetched again on the next poll.
- **A session that is gone.** When the session folder (`SessionMailbox.sessionDirectory`) does not exist (ENOENT, or ENOTDIR when a parent is not a folder), nothing is written, the answer is logged to `relay.log` as `AnswerSessionGoneError`, and it is acknowledged so it is not handed over again. Only a folder that does not exist counts as gone: any other error checking the folder (such as EACCES) is logged, nothing is written, and the answer is left unacknowledged and retried on the next poll. The same rule applies to the check for an existing answer file: only a missing file means "not written yet".
- **Invalid answers.** An element that is not a valid `agent.answer` is logged as `InvalidAnswerError`. When it still carries a UUID `payload.questionId` it is acknowledged, so a bad answer cannot block the 100 behind it forever; otherwise it can only be logged.
- **Expiry.** A question still open 3900 seconds after it opened, the `dash-hooks await` timeout of 3600 seconds plus a 5 minute margin, is dropped from `questionIds` and logged to `relay.log` as `OpenQuestionExpiredError`: past the timeout no agent is still waiting for its answer. The check runs on every pass, and the bench daemon applies the same rule. An answer that arrives for an expired question is still written to the inbox and acknowledged as for any other, whenever a poll fetches it.
- **Idle exit.** The relay polls answers, and does not take its idle exit, while any question is open or any id is in `pendingAckIds`, however long nothing else happens; once every open question has expired and no acknowledgement is owed it takes its normal idle exit. It still stops at once, between passes, on a refused key (halt), on losing `relay.pid` or the permission to relay, and on hand-over to the bench daemon; both sets stay in `relay-open-questions.json` for whoever sends next.
- **Presence cache.** `away.json` in the state directory holds `{"away": true|false, "updatedAt": "<ISO time>"|null, "fetchedAt": "<ISO time>"}`: the flag and when the owner last changed it, as `GET .../presence` returned them as `{away, updatedAt}`, and when the sender last heard from Mission Control. It is replaced atomically (temporary file, mode 0600, rename) and sits in the Dash state folder, not the tool-neutral mailbox root, because it is Dash's own state. The sender sends the `ETag` of the last 200 back in `If-None-Match`; a 304 has no body and only renews `fetchedAt`. After a restart it asks without an `ETag` and gets a full answer. A failed request, or a failure to write the file, leaves it as it was, and is retried only at the next presence interval.
- **Errors.** The three calls follow the heartbeat conventions: a 401 or 403 halts the sender as a refused key does, and for the mailbox and answers calls a network error, timeout, 5xx, other non-2xx status or unreadable answer makes the pass fail and the sender back off exactly as for heartbeats. Any presence failure other than a refused key, including failing to write `away.json`, is logged (once per run of consecutive failures) and does not fail the pass: the sender carries on, so heartbeats are not delayed and the idle exit is not blocked, and it asks again at the next presence interval.

### Mission status

Where the bench daemon is not the sender, the relay also reports how each mission running on this machine is going, when flight-rules is installed. Only the sender that holds the single-sender claim reports, so one machine never reports a mission twice, and the bench daemon's README points here for the semantics it mirrors.

- **What it reads.** The mission scope records (see Mission scope records). Among the records of sessions that have not ended, the sender takes one per distinct repository, kind and id (the record's directory stands in for a repository that is unknown), and runs `flight-rules mission status <kind> <id>` with the record's `cwd` as its working directory, without a shell, with a 30 second timeout and a 4 MiB cap on stdout. A session counts as ended when the session ledger says so.
- **Cadence.** The first pass starts when the relay does, and each mission is read at most once per `DASH_RELAY_MISSION_POLL_MS` (60 seconds by default, `missionPollMs` in the relay configuration), counted from when its previous read started, however long other missions took. A pass starts once the earliest mission is due again, or after one interval when there is none, so a new mission is found within an interval. A pass runs beside the sender's own loop and is never waited for: a slow flight-rules does not delay heartbeats or mailbox delivery, and a pass still running when the relay takes its idle exit is abandoned and its process stopped. Mission polling never keeps the relay alive. A mission is therefore reported only while a relay is running, and a relay that has exited reports it at its next start.
- **What it posts.** Stdout that is the flight-rules v1 status, with `v` equal to 1 and the fields the standards `mission.status` message defines for it, goes to `POST /api/agents/<reporterName>/missions` as a `mission.status` envelope carrying the record's session, harness, repository and scope. A non-zero exit still counts when stdout is that JSON, because flight-rules prints the status and then exits non-zero when it finds a dependency cycle.
- **No flight-rules, no report.** With no `flight-rules` executable on the PATH nothing is posted and the relay writes a single line to `relay.log` per run. An older flight-rules without the `mission status` verb prints no JSON, which is the same as any other output that is not a v1 status.
- **Best effort.** A snapshot that cannot be had or posted (no JSON, a `v` other than 1, a timeout, output past the cap, a vanished directory, or any answer but a 2xx) is logged to `relay.log` once per run and dropped. The next pass is fresher, so nothing is retried. A 401 or 403 halts the sender as it does for heartbeats.

## Sending token and cost usage to Mission Control

Heartbeats carry status only. Claude Code reports tokens and cost itself, as OpenTelemetry metrics, and Mission Control keeps them per session and shows them with the session the heartbeats describe. Claude Code exports metrics to one endpoint, and a laptop often already sends them to another collector, so `dash-hooks` runs a small local receiver, the tee, that takes each export and forwards it unchanged to Dash and to every other collector you list. Neither has to give way to the other.

Add a `tee` section to the same `~/.config/dash/hooks.json` the relay reads. Dash is always an upstream, reached with the relay's `apiUrl` and `apiKey`, so `upstreams` lists only the others:

```json
{
  "apiUrl": "https://dash.example.com",
  "apiKey": "dash_live_…",
  "reporterName": "seth-laptop",
  "tee": {
    "port": 4318,
    "upstreams": [
      {
        "url": "https://otel.example.com/v1/metrics",
        "headers": { "Authorization": "Bearer …" }
      }
    ]
  }
}
```

Each upstream's `url` is its metrics endpoint exactly as you would give it to an exporter, and its `headers` go with every export to that upstream and nowhere else. `port` is optional and defaults to 4318, the OTLP/HTTP port. An empty `"tee": {}` forwards to Dash alone, and a file with no `tee` section starts no tee. The file must stay readable only by you, since it now holds upstream credentials too. The key needs `telemetry:write` as well as `heartbeat:write`.

Then point Claude Code's metrics at the local tee, keeping whatever protocol it already uses, since the tee forwards the bytes as they come and Mission Control reads both `http/protobuf` and `http/json`:

```sh
export CLAUDE_CODE_ENABLE_TELEMETRY=1
export OTEL_METRICS_EXPORTER=otlp
export OTEL_EXPORTER_OTLP_PROTOCOL=http/protobuf
export OTEL_EXPORTER_OTLP_METRICS_ENDPOINT=http://127.0.0.1:4318/v1/metrics
```

Only `OTEL_EXPORTER_OTLP_METRICS_ENDPOINT` changes. Logs and events keep their existing endpoint and `OTEL_EXPORTER_OTLP_HEADERS`, which still authenticate them to an existing collector. The tee ignores headers on incoming requests and builds outgoing headers only from each upstream's `headers` entry in `hooks.json`, so a metrics collector's credentials must also be listed on its `upstreams` entry. The tee starts the way the relay does: after a hook writes a heartbeat, it starts a detached `dash-hooks tee` if none is running. It listens on `127.0.0.1` only and accepts `POST /v1/metrics`, as `application/json` or `application/x-protobuf`. It exits once nothing has been exported for 15 minutes and Dash has everything, and the next hook starts another.

How it behaves:

- **Dash is delivered, not just attempted.** The tee answers Claude Code once an export is saved under `tee/` in the state directory, then sends it to Dash from there, in order, and deletes it when Dash accepts it. While Mission Control is unreachable, or answering 5xx, 429 or 401/403, the exports stay on disk and are retried, waiting twice as long after each failure up to 5 minutes. They survive the tee, Mission Control or the laptop restarting. An export Dash answers with any other 4xx will never be accepted, so it is logged and dropped. The buffer holds 64 MB; past that the oldest exports are dropped.
- **Other upstreams are best-effort.** Each gets the export straight away, in parallel, with a 30 second limit. One that is down, slow or refusing costs the others nothing and delays nothing, and an export it misses is not retried.
- **Nothing secret is logged.** Failures go to `tee.log` in the state directory, moved to `tee.log.1` past 1 MB, naming the upstream by host and the HTTP status or error code, never a header value or a URL's query.
- **One at a time.** `tee.pid` holds the running tee's process ID, as `relay.pid` does for the relay. If another program already uses the port, the tee logs that and exits; choose another `port` and update the endpoint to match.

| Path      | What it holds                                                    |
| --------- | ---------------------------------------------------------------- |
| `tee/`    | One file per export Dash hasn't accepted yet                     |
| `tee.pid` | The running tee's process ID                                     |
| `tee.log` | What went wrong while forwarding, moved to `tee.log.1` past 1 MB |

The tee forwards a compressed export with its `Content-Encoding` as sent, but Mission Control reads uncompressed bodies only, so leave `OTEL_EXPORTER_OTLP_COMPRESSION` unset (its default is none).

Mission Control receives metrics at `POST /api/agents/otlp/v1/metrics`. When Dash is the only place metrics go, Claude Code can export to it directly with `OTEL_EXPORTER_OTLP_METRICS_ENDPOINT=https://dash.example.com/api/agents/otlp/v1/metrics` and `OTEL_EXPORTER_OTLP_HEADERS="Authorization=Bearer dash_live_…"`.

Mission Control keeps `claude_code.token.usage` by type (input, output, cache read, cache creation) and model, and `claude_code.cost.usage` in US dollars, matched to a session by the `session.id` attribute. It ignores every other metric, and logs and events. Claude Code reports deltas by default, which Mission Control adds up; cumulative reports work too, with the later reading replacing the earlier. Usage that arrives before a session's first heartbeat is kept and joins when the session appears. The totals are `usage` on each session of `GET /api/agents/sessions`, and Mission Control publishes `agent.session.usage.updated` when they change.

## Waiting for an answer to a non-blocking question

`dash-hooks await <questionId> [--timeout <seconds>]` is not a hook. It waits for the answer to a question the agent asked without stopping, so the agent can keep working and be woken when the person replies. Dash writes the answer to `inbox/<questionId>.answer.json` in the session's mailbox folder, named by the question so the waiter needs only the ID. The folder is found from `CLAUDE_CODE_SESSION_ID`, which Claude Code sets for every Bash command; when it is unset, every session's inbox under the mailbox root is checked. It watches the mailbox root and re-checks every second, answers at once if the file already exists, and waits up to `--timeout` seconds: 3600 by default, which is also the most it accepts, because the relay stops fetching a question's answer 3900 seconds after the question opened (see Expiry above). It leaves the answer file in place: the agent reads it, then deletes it.

Start it as a background Bash command. When it exits the idle session wakes, but the agent is told only the exit code and the path of the command's output file, not the output, so the exit code says what happened:

| Exit code | Meaning                                                                   |
| --------- | ------------------------------------------------------------------------- |
| 0         | Answered; the output file holds a summary and the answer                  |
| 4         | Withdrawn or cancelled, so there is no reply; the output file names which |
| 1         | Failed; the reason is in `hooks.log` in the state directory               |
| 2         | Timed out with no answer                                                  |
| 3         | The ID is not a UUID, or the arguments are wrong                          |

```sh
dash-hooks await 0198f3c2-7d5e-7a41-9b0c-3f2a6d1e8c55 --timeout 3600
```

On exit code 0 or 4, read the output file named in the wake notification: its first line is a summary and the rest is the `agent.answer` JSON. On 0 its `outcome` is `answered` and it is the person's reply from Dash; on 4 the `outcome` is `withdrawn` or `cancelled` (with a `reason` when withdrawn) and there is no reply. A file that is not a valid `agent.answer` for the question exits 1. Delete the answer file once it is read.

## Sending a plain `AskUserQuestion` to Dash

Most agents ask with `AskUserQuestion`, not the mailbox. When the `PreToolUse` hook for `AskUserQuestion` (Claude Code only) sees that the routing rule picks Dash, it writes the question into the session's mailbox, waits for Dash's answer and answers the tool itself, so the terminal dialog never opens. The heartbeat is written first, as for every ask, so the Needs you item opens and the ingest links the question to it.

- **Routing.** A session routes to Dash when its `session.json` in the mailbox folder has `{"role": "orchestrator"}`, or when the cached `away.json` says `"away": true`. A missing or unreadable descriptor means a worker, and a missing or unreadable `away.json` means not away. Any other session behaves as before: heartbeat only, no output, and the 5-second hook deadline still applies. A routed hook lifts that deadline.
- **The question.** An `agent.question` with `blocking: true`, the tool call's `toolUseId`, and the raw `tool_input.questions` mapped across (header, options, descriptions, previews and `multiSelect` kept; empty descriptions and previews dropped). `links` and `context` name the repository and branch when the working directory is in a repository checkout. The envelope `id` is the question ID. The hook then starts the relay, so the outbox gets forwarded.
- **The answer.** It waits for `inbox/<questionId>.answer.json`. On `answered` it prints `{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"allow","permissionDecisionReason":"Answered in Dash","updatedInput":{"questions":<raw questions>,"answers":{"<question text>":"<answer>"}}}}`, deletes the file and exits 0. Each answer is the "Other" text when there is one, else the selected labels joined with a comma and a space (Claude Code reads those as separate selections for a multi-select). A skipped question has no entry. Questions are matched to answers by text, falling back to order.
- **Falling through.** The hook prints nothing and exits 0, so the terminal dialog appears, when the hook withdraws, which it does whenever it releases the dialog without an answer: Dash cancelled the question (the answer file's `outcome` is `cancelled`; Mission Control treats a withdrawal of an already closed question as a duplicate, so the relay deletes it), the answer file is not an `agent.answer` for the question (also logged to `hooks.log`), or the wait ended as below. It writes an `agent.answer` with `outcome: withdrawn` and `answeredIn: terminal` to the outbox: `reason: away-off` when a worker session sees "I'm away" switch off (checked every second; an orchestrator does not stop waiting for that), and `reason: agent` for a cancellation, an unreadable answer or running out of time. The same `reason: agent` withdrawal is written when the hook receives SIGTERM, SIGINT or SIGHUP while it waits, after which it exits 0 and prints nothing; the plugin launcher `exec`s `dash-hooks` so those signals reach it.
- **Timeout.** `hooks.json` gives the `AskUserQuestion` `PreToolUse` hook a `timeout` of 3600 seconds, and the hook withdraws 5 seconds before that, since Claude Code kills a hook that runs to its timeout. If Dash answers in the moment between a withdrawal and its delivery, Mission Control keeps the Dash answer, but the hook has already released the dialog; the stray answer file is left for retention to remove.

## Handing Dash a mockup

`dash-hooks artifact` is not a hook. It gives Dash a file to look at, such as an HTML mockup or a diagram, so the agent never hashes, copies and writes an `agent.artifact` envelope by hand. It copies each file into the session's mailbox as `artifacts/<sha256>`, and only then writes the [`agent.artifact`](../standards/README.md) envelope to `outbox/`, so Dash never sees an envelope whose content is missing. Both are built under a dot-name and renamed into place, with mode 0600 in 0700 folders. The session is `--session`, else `CLAUDE_CODE_SESSION_ID`, the same one `dash-hooks await` uses.

```sh
dash-hooks artifact --kind html --widths compact,wide --title "Settings layout" \
  --variant A="Dense table"=./a.html --variant B="Grouped"=./b.html
```

It prints `{ artifactId, version, envelopeId, variants: [{ key, sha256 }] }`; refer to the `artifactId` in an `agent.question` 1.1 `artifacts` list. One file can be given as a positional argument instead of `--variant`. `--artifact <artifactId>` publishes the next version of an artifact this session already published, keeping its `artifactId`; the last version is kept in `artifacts/.<artifactId>.json`, a dot-name so it is never mistaken for content. `--addresses <commentId,...>` names the `artifact.comment` messages the new version answers.

Every file is checked before anything is written, and a failed check exits non-zero with a message and writes nothing: the file exists, is at most 2 MiB, and fits the kind (HTML for `html`, a PNG, JPEG, WebP or SVG image for `image`, UTF-8 text for `markdown` and `mermaid`); HTML needs a viewport meta tag. `links` carries `--repository`, `--branch`, `--ticket` and `--pull-request`; the repository (`owner/name`) and branch default to the working directory's `origin` remote and checked-out branch, and are left out when they can't be found. Exit codes: 0 published, 3 bad arguments, no session or an unknown `--artifact`, 4 a file or the envelope failed validation, 1 anything else, which goes to `hooks.log`.

## Switching "I'm away" from the command line

`dash-hooks away [on|off]` reads or sets the owner's "I'm away" flag in Mission Control, for example just before closing a laptop. It is not a hook and starts no relay. It uses the same configuration as the relay (`hooks.json` and the `DASH_API_URL`, `DASH_API_KEY` and `DASH_REPORTER_NAME` overrides) and the same key, which needs `heartbeat:write`.

- `dash-hooks away` asks `GET /api/agents/<reporterName>/presence` and prints `I'm away: on (changed <time>)` or `I'm away: off`, then refreshes `away.json`. When Mission Control can't be reached it prints the cached state and its age instead, such as `I'm away: on (changed <time>) (from the cache, 5m old; Mission Control is unreachable)`, and exits 0. With no cache either it is an error.
- `dash-hooks away on` and `dash-hooks away off` send `PUT /api/agents/<reporterName>/presence` with `{"away": true|false}`, then write `away.json` in the format described under [Bringing answers back and caching "I'm away"](#bringing-answers-back-and-caching-im-away), so the hooks see the change at once, then print the new state. The running relay's poller picks the change up on its next presence interval, and every other forwarder sees it within its poll. If the `PUT` fails nothing is written.
- **Errors.** Missing or invalid configuration, a refused key (401 or 403), or Mission Control unreachable when setting prints one line to stderr and exits 1; the key is never printed or logged. Arguments other than `on` or `off` print the usage and exit 3.

The plugin's `bin/dash-hooks` shim passes every argument through, so the command works from a Claude Code Bash command as soon as the plugin has installed a `dash-hooks` that has it.

## Using it as a library

The package's job is the `dash-hooks` command. Its only export is `HooksConfig`, for a reader such as the relay that needs the same state directory layout: `HooksConfig.fromEnvironment()` resolves the directory as the hooks do, and `outboxDirectory`, `sessionsDirectory` and `logPath` name what is inside it. Everything else is internal and can change in any release.

## Cost per hook

Each hook is a short-lived Node process. On an Apple-silicon Mac it takes about 50 ms, of which about 19 ms is starting Node and about 30 ms is loading Zod and the standards schemas; the lock, the counter and the append take about 1 ms. `PostToolUse` runs as an async hook, so it adds nothing to a tool call's wait; the other hooks run inline so their heartbeats keep their order.

Checking whether a relay is running, which every hook that writes a heartbeat does, takes under 0.1 ms. When none is, the hook starts one as a detached process and doesn't wait for it.

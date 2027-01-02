# bench-daemon

The program that runs on a bench, a Mac or Linux desktop where agents work, and
speaks for it to Dash. It is a Go module that reads and writes the messages in
`packages/standards/go`.

## Commands

- `bench-daemon pair --api-url <url>` shows a code and a link. You approve the
  code in Dash with a passkey, and the daemon receives a key scoped to that
  bench. Pairing a bench that is already paired replaces its key. Without
  `--api-url` it reuses the address from the earlier pairing.
- `bench-daemon status` says whether the bench is paired, whether Dash accepts
  its key, and whether the service is installed, whether its process runs, and
  where its logs are. It exits non-zero when the bench is not paired, Dash does
  not accept the key, or the service is installed but not running.
- `bench-daemon run` loads the pairing, checks it by fetching the bench's
  config when Dash answers, and keeps running until it receives SIGINT or SIGTERM. While it
  runs it forwards the agents' heartbeats to Dash (see below) and reports what
  the bench is and how it is doing (see Reporting the bench). If Dash cannot
  be reached at start it stays up: it starts from the last config it kept in
  `last-config.json` beside the metrics backlog, or with none waits and retries
  the fetch, doubling the wait with jitter from about 1 second up to 5 minutes
  and logging each failure. A start from the kept config is not checked until
  Dash answers. A key Dash rejects, or a config request it refuses as invalid
  (a 4xx other than 408, 425 or 429), ends it.
- `bench-daemon install` makes the daemon a service of the operating system,
  so the bench reports from boot or login without a terminal open, and then
  starts it. It refuses until the bench is paired. Installing again replaces
  the service. It also writes `bench-daemon.json` in the hooks' state
  directory, so the hooks' own relay stands down (see Forwarding heartbeats).
  `--dry-run` prints the files it would write and the commands it would run,
  and changes nothing. On a Mac, launchd lets only the GUI session load a user
  agent, so over SSH install never unloads a loaded agent: with an unchanged
  plist it restarts the agent in place (`launchctl kickstart -k`), with a
  changed plist it refuses, and when it must load the agent and cannot it says
  the daemon is not running. In each case it prints how to finish: run
  `bench-daemon install` from a Terminal in the GUI session, or, when the
  refusal came from a changed plist, run the printed `launchctl bootout` and
  install again, or, when the load failed, run the printed
  `sudo launchctl bootstrap gui/<uid> <plist>` yourself.
- `sudo bench-daemon install --headless` is the macOS install for a bench
  nobody is logged in on, such as a Mac reached over SSH. It installs a
  LaunchDaemon that runs as you and starts at boot (see Running headless on
  a Mac). Installing either mode replaces the other one of your own, so a
  bench never has both; going back to the agent is
  `sudo bench-daemon install`, because removing the daemon needs root. On a
  Mac shared by several accounts, see Shared Macs below.
- `bench-daemon uninstall` stops the service and removes what `install` wrote,
  including the logs and `bench-daemon.json`, so the hooks' relay sends again.
  It leaves the pairing alone. It also takes `--dry-run`. Removing a headless
  install needs `sudo bench-daemon uninstall`.
- `bench-daemon update [--check]` installs the newest release now, or with
  `--check` only says whether there is one (see Updating).
- `bench-daemon unpair` removes the key and the config from this machine. It
  does not revoke the key in Dash.

## Mission Control's address

Mission Control moved from `https://api.dash.doublel.studio` to
`https://dash.doublel.studio/mc`, and the old host stops answering at the
cutover. A bench paired before the move saved the old address as `apiUrl` in
its config file, and the daemon follows the move by itself:

- When the saved `apiUrl` is exactly `https://api.dash.doublel.studio`, with or
  without a trailing slash, `run` and `pair` first ask
  `https://dash.doublel.studio/mc/healthz` with a plain request that carries no
  bench key. Before the cutover that path belongs to the web app and answers a
  404 page, so the daemon keeps the old address. After it, the path answers
  Mission Control's health JSON (an object with `status` and `checks`), and the
  daemon saves `https://dash.doublel.studio/mc` as `apiUrl` and uses it from
  then on. Any other answer, or no answer within a few seconds, keeps the old
  address. `pair --api-url https://api.dash.doublel.studio` after the cutover
  pairs against the new address.
- A daemon that is already running when the cutover happens sees its requests
  to the old host fail at the connection or the TLS handshake. It then asks
  again, at most once a minute. When the new address answers, it saves it,
  says so once, and exits with an error so launchd (`KeepAlive`) or systemd
  (`Restart=always`) starts it again on the new address. A daemon run by hand
  with `bench-daemon run` exits the same way and says to start it again.
- Any other saved address, such as a self-hosted or local one, is never probed
  and never rewritten. `status` reports the saved address and does not probe.
- The save keeps the bench id and `autoUpdate`, and replaces the file
  atomically with mode `0600`. The kept config in `last-config.json` is keyed
  on the address, so the first start on the new address fetches the config once.

A bench with automatic updates off does not get this change by itself. Update
it by hand with `bench-daemon update` before the cutover, or re-pair it with
`bench-daemon pair --api-url https://dash.doublel.studio/mc`.

## Where things live

The key is in the macOS Keychain or the Linux Secret Service under the service
name `dash-bench-daemon`, or on a headless Linux machine in a systemd
credential (see Headless Linux). It is never on screen, and the only plain file
it lives in is the 0600 key file of a headless macOS install (see Running headless on a Mac).
`bench-daemon status` says which store holds it. The
config file, `bench-daemon/config.json` in the user's config directory, holds
only Dash's address, the bench id and your own choices: `autoUpdate` (see
Updating) and the caps on task containers (see Task stacks).

Metrics samples that Dash has not yet taken wait in
`bench-daemon/metrics-backlog.jsonl` under `$XDG_STATE_HOME` when that is an
absolute path, else under `~/.local/state`, the same state home the hooks use.
`bench-daemon status` prints the path.

## Headless Linux

`pair` tries the system keychain first, as on a desktop. When a Linux machine
has no usable Secret Service, it falls back to systemd-creds. When neither is
available, `pair` refuses before the code is shown, so a key is never issued
that has nowhere to go, and the refusal lists both options below.

**systemd-creds.** Needs systemd 256 or newer, which can encrypt per-user
credentials without root (`systemd-creds --version`). `pair` encrypts the key
with `systemd-creds encrypt --user` to
`bench-daemon/bench-api-key.cred` in the user's config directory, mode 0600,
bound to the host key or TPM. The key goes to systemd-creds on stdin and comes
back on stdout, so it is never in an argument or a plain file. The daemon
decrypts it with `systemd-creds decrypt --user` when it needs it, so pairing
again reaches a running service without editing its unit. `unpair` deletes the
credential file.

**gnome-keyring.** Needs `gnome-keyring` and `dbus-user-session`, with the
keyring unlocked on the user's systemd bus (`$XDG_RUNTIME_DIR/bus`), the bus
the installed `systemctl --user` service uses. The service then reads the key
through the daemon's Secret Service code unchanged. The requirements are:

- Lingering is enabled (`loginctl enable-linger`), so the user's bus stays up
  without a login session.
- The keyring is unlocked on that bus.
- `bench-daemon pair` and `bench-daemon install` run from a shell that can
  reach that bus.

The keyring must be unlocked again after every reboot; until it is, the service
cannot read the key.

Pairing through one store removes the key an earlier pairing left in the
other.

## Reporting the bench

`run` tells Dash what the bench is and what it is doing, with the bench's key,
as the standards package's messages. Each kind of report runs on its own, so a
Dash that is slow to answer one never holds up another, a metrics sample, or
the heartbeats.

- **`bench.info`** says what the bench is: hostname, operating system and
  version, architecture, processor, memory and the daemon's version. It is sent
  at start and again whenever the description changes, which the daemon checks
  every 5 minutes. Its `tasks.sandbox` field says whether the bench can run
  containers, from the engine on the first of these sockets that answers:
  `DOCKER_HOST` when it is a unix socket, `/var/run/docker.sock`, OrbStack's,
  Docker Desktop's and a rootless engine's. The socket in use is kept while it
  works. It names the runtime and its version, or gives the reason there is
  none. A bench that is not ready for containers takes no tasks, and
  `tasks.reason` says why.
- **`bench.metrics`** is one sample every sampling interval, 30 seconds unless
  the bench's config says otherwise: processor use, memory, disk use for each
  mounted volume and network traffic since the previous sample. On a Mac,
  volumes that share one disk's space count once, and read-only volumes other
  than the system's own, such as simulator runtimes and NTFS drives, don't
  count. The first sample after the daemon starts reports no traffic. Each
  sample is its own message, with `sampledAt` the time it was taken.
- **`bench.processes`** is sent every sampling interval for the watch list Dash
  keeps for the bench: for each name, whether it is running, how many instances,
  their combined processor use as a share of one core, and their combined
  memory. Processes are matched by exact name and reported by count only, never
  by process id or command line. A report that fails is not kept, because the
  next one is fresher.
- **`bench.harnesses`** lists the agent harnesses found on the bench. The
  harnesses the daemon knows, and the command that prints each one's version,
  are fixed in `internal/harness`: `claude --version` for `claude-code`,
  `codex --version` for `codex`, and likewise `gemini-cli`, `cursor-agent`,
  `opencode`, `aider` and `copilot-cli`. Each is run directly, never through a
  shell, with no input and a 10 second limit, and only harnesses that are
  installed and print a readable version are reported. A service's `PATH` is
  short, so the daemon also looks in `~/.local/bin`, `~/.claude/local`,
  `~/.npm-global/bin`, `~/.bun/bin`, `~/.cargo/bin`, `/opt/homebrew/bin` and
  `/usr/local/bin`. The list is sent at start and rechecked every hour, and
  straight after an update runs: `Sampler.Recheck` is what code that runs an
  update calls.
- **The config** is fetched at start and then polled every 60 seconds with its
  `ETag`, so a poll with nothing changed costs no body. A new watch list applies
  at the next report and a new interval at the next sample. The last config is
  kept on disk, so a start while Dash is down begins from it and the poll
  replaces it once Dash answers.

### While Dash is unreachable

Samples are taken whether or not Dash can be reached. Every sample goes into a
backlog first, and a separate sender takes the oldest, sends it, and removes it
once Dash has answered for it. The backlog holds about an hour, 120 samples at
the default interval, and when it is full the oldest sample is dropped. When
Dash is back the sender drains what waited, oldest first, so a 30 minute outage
leaves no gap. The sender waits twice as long after each failure up to 5
minutes, and gives up on a sample Dash refuses as invalid, since sending it
again cannot change the answer. Dash stores a sample once per `sampledAt`, so a
sample sent twice is harmless.

The backlog survives a restart. It is an append-only file of samples and of the
time through which Dash has answered; a line that cannot be read, such as one
cut short by a crash, is skipped, and the file is rewritten to just the samples
still waiting once it has grown to a few times the backlog's size. If the file
cannot be opened the daemon says so and keeps the samples in memory. Heartbeats
are never dropped; they stay in the hooks' outbox as described below.

## Running as a service

The service runs as the user, so the daemon can read the user's keychain and
the hooks outbox in the home directory.

- On macOS it is a launchd user agent,
  `~/Library/LaunchAgents/com.good-ground-collective.dash.bench-daemon.plist`.
  It starts at login and launchd restarts it if it exits. Its output goes to
  `~/Library/Logs/bench-daemon/bench-daemon.log`.
- On Linux it is a `systemd --user` unit,
  `bench-daemon.service` in `~/.config/systemd/user`. It restarts if it exits,
  and its output goes to the user journal: `journalctl --user -u
bench-daemon.service`. A user unit only starts at boot while lingering is
  enabled for the user, so `install` runs `loginctl enable-linger <user>`. If
  that is refused, `install` prints the exact command for someone who is
  allowed to run it, and carries on. `uninstall` leaves lingering on, because
  other services may rely on it, and prints the command that turns it off.

`bench-daemon status` says where the logs are, which mode is installed (agent
or headless), whether the service's process is running, and whether the login
keychain is locked.

### Running headless on a Mac

A LaunchAgent runs only inside a logged-in desktop session. When that session
ends, at a logout or a reboot, launchd unloads the agent with it, and a Mac
with nobody at the screen cannot load it again, even over SSH. A bench that
must keep reporting without a desktop session installs a LaunchDaemon instead:

```sh
sudo bench-daemon install --headless
```

The daemon is `/Library/LaunchDaemons/com.good-ground-collective.dash.bench-daemon.plist`
in the `system` domain, with `UserName` set to you, not root. Under `sudo`
the daemon is defined for the user who ran `sudo` (`SUDO_USER`), so the config,
the hooks' state and the log under `~/Library/Logs/bench-daemon` are yours.
launchd starts it at boot with nobody logged in and restarts it if it exits.
It gets `HOME` and a `PATH` in its plist, because a LaunchDaemon starts with
almost no environment. Install works over SSH, boots out your LaunchAgent if
you had one, and refuses to run without root.

A LaunchDaemon cannot read your login keychain: macOS keeps that keychain
unlocked only for the security session that unlocked it, so unlocking it over
SSH never reaches a system-domain job. So the install moves the bench key out
of the keychain. It reads the key from your login keychain, copies it to
`bench-daemon/bench-api-key` in your config directory (mode 0600, in a 0700
directory), hands the file to you (not root), and only then deletes the
keychain item, all before it writes the plist. If handing the file over or
deleting the keychain item fails, install removes the copy, leaves the key in
the keychain and writes nothing, so running it again retries the whole move.
Unlock the keychain in the same shell first:

```sh
security unlock-keychain ~/Library/Keychains/login.keychain-db
```

If the keychain is locked, install stops with that command, writes nothing and
leaves the key where it was. Run it again after unlocking. If the key file
already exists, install leaves the keychain alone. After that the daemon
reads the key from the file at boot with no unlock, `pair` writes the file
when the headless service is installed, and `status` and `unpair` use the file
whenever it exists; `unpair` deletes it. `uninstall` leaves the file, which a
later LaunchAgent install keeps using. The file is not encrypted: it has the
same protection as the SSH keys and CLI tokens on that machine.

To go back to a LaunchAgent, run `sudo bench-daemon install` (no `--headless`).
It removes the LaunchDaemon, installs the agent for the user who ran `sudo`,
checks only that the bench is paired,
and hands every file it writes (the plist, the log, the hooks marker and the
directories it created) to you. Without `sudo` it refuses while the daemon is
installed and says so. If the daemon is not running, `status` tells you to run
`sudo bench-daemon install --headless`.

A laptop keeps the LaunchAgent, which needs no `sudo` and stops at logout.
`--headless` is macOS only; a Linux service already starts at boot once
lingering is on.

#### Shared Macs

A Mac has one headless service. `sudo bench-daemon install --headless` refuses
when another account owns it, names that account, changes nothing, and says to
run `sudo bench-daemon uninstall` from that account first. `bench-daemon
install` (the agent) leaves another account's headless service running, and
`status` says in one line that it is there. If the service's plist cannot be
read, so its owner is unknown, install stops, and so does uninstall unless
this account has its own agent to remove. Both print how to check the owner
with `sudo plutil -p` and, only if it is yours or abandoned, remove it as
root.

## Forwarding heartbeats

The dash hooks write each agent heartbeat to a local outbox, and on a bench
the daemon sends them. It reads the outbox in the hooks' state directory
(`$DASH_STATE_DIR`, else `$XDG_STATE_HOME/dash`, else `~/.local/state/dash`,
the same lookup the hooks use) and posts the heartbeats to Dash in order,
a batch at a time, with the bench key from the keychain. See
`packages/hooks/README.md` for the files. A service does not see variables set
in a shell, so it can resolve a different state directory or reporter name than
the hooks do. The variables that matter are `DASH_STATE_DIR`, `XDG_STATE_HOME`,
`XDG_CONFIG_HOME` and `DASH_REPORTER_NAME`: a bench whose hooks set any of them
has to give the service the same ones. `bench-daemon status` prints the state
directory and reporter name the service resolves, so a mismatch shows up there
rather than as an empty outbox.

- **Never dropped.** A heartbeat leaves the outbox's unsent part only when Dash
  has answered for it, and the daemon records that in the same
  `relay/<sessionId>.json` cursor files the hooks' own relay uses. While Dash
  is unreachable, answers with an error, or refuses the key, the heartbeats
  stay in the outbox and the daemon retries, waiting twice as long after each
  failure up to 5 minutes, for as long as the outage lasts. It reads the key
  again for every batch, so pairing the bench again fixes a refused key
  without a restart. The hooks delete an outbox nobody has touched for 7 days,
  which is the only way a heartbeat is lost.
- **One sender.** While it runs, the daemon holds `relay.pid` under the same
  lock the hooks' relay takes, and checks the claim again before every pass
  over the outbox: it writes it again if it went stale, and sends nothing while
  another live process holds it. Mission Control keys a session by the key that
  reports it, so sending from two keys would show one session twice. So on a
  bench the daemon is the only sender: `bench-daemon install` writes
  `bench-daemon.json` in the hooks' state directory, naming the service file,
  and while that file names a service file that exists the hooks start no relay,
  even while the daemon is stopped. Heartbeats wait in the outbox, and the
  daemon, restarted by launchd or systemd, sends them in order. `bench-daemon
uninstall` removes the file, and the hooks' relay sends again. This replaces
  the ticket's line that the relay works as before when the daemon stops, by
  decision on 2026-11-30. A machine without the service installed is unchanged.
- **Taking over from a running relay.** A relay already sending when the service
  is installed stops at its next poll, after saving the batch in flight, because
  it sees `bench-daemon.json`. A daemon run by hand while a relay is sending
  writes its process ID to `relay.takeover` while it waits, and the relay hands
  over the same way, so the daemon starts sending within a poll however many
  heartbeats keep arriving. The daemon removes the request once it holds the
  claim, and when it stops it releases `relay.pid` even while shutting down.
- **Reporting name.** Heartbeats are reported under `DASH_REPORTER_NAME` when
  it is set, else the `reporterName` in the hooks' `hooks.json`, the order the
  hooks use, so a session keeps one name whichever of the two sends it, and
  under the bench id when neither names one. Only the name is read
  from the file; the daemon never uses its key. Until agents are registered to
  benches, a bench key may report under any name.

### Forwarding the mailbox

The same forwarding carries the agents' session mailboxes. A task run has
roots of its own (see A run's own state folders); what follows is said of the
bench-wide ones, and holds for a run's too. The daemon lists
`<mailbox root>/<session>/outbox/*.json` for every session folder, where the
mailbox root is `$AGENTIC_STATE_DIR`, else `$XDG_STATE_HOME/agentic`, else
`~/.local/state/agentic`, the standards package's lookup, and posts the
envelopes, such as an `agent.question`, to `POST /api/agents/<reporterName>/mailbox`
under the same reporter name and bench key as the heartbeats. It delivers
exactly as the hooks' relay does, so either can take over from the other.

- **What is sent.** One envelope per file, in order of session folder and then
  file name, at most 100 to a request. Names starting with `.` and names not
  ending `.json` are ignored: writers build a dot-file and rename it into place.
  It looks again every second.
- **Which answers delete the file.** Dash answers one result per envelope.
  `created`, `duplicate` and `invalid` each delete that envelope's file, after
  Dash has answered for it; `invalid` first writes the reason and its issues to
  `relay.log` in the hooks' state directory. For an `agent.question` it also
  writes them into the session's inbox as `<questionId>.answer.json`, an
  `agent.answer` with `outcome: refused` and the issues in `issues` (Dash's
  reason code as the one issue when it names none), unless an answer file is
  already there, so the agent's `dash-hooks await` exits with code 5 at once
  instead of waiting for an answer that cannot come. When that write fails it is
  logged and the file is deleted all the same, so a lasting fault cannot keep
  the daemon busy. For an `agent.artifact` it writes the reason and the issues
  as JSON to `<session>/artifacts/.<artifactId>.v<version>.refused.json`, which
  the artifact's publisher can read, since a refused artifact never gets an
  `artifact.status`. A record that cannot be written is logged and the file is
  deleted all the same, and the artifact is no longer awaited either way. When
  the artifact is published again and Dash takes that version, the record is
  deleted. For a mission note or an `agent.report` it writes
  `{"noteId", "reason", "issues"}` to
  `<session>/notes/.<envelopeId>.refused.json` before the file is deleted, so
  its sender does not take a refused one for saved. `noteId` is the envelope's
  id, for a report too. A record that cannot be written is logged and the file
  is deleted all the same, except for a note the daemon holds back itself (see
  [Boxed runs](#boxed-runs)). For an `agent.question`, an `id-in-use` refusal is
  only logged: Dash gives it when another key holds the question's id, so the
  question may be open in Needs you after the relay and the daemon took over
  from each other, and its agent must keep waiting. A lone envelope Dash answers
  `413` for is refused as `too-large` before it is set aside, and for an
  `agent.artifact`, a mission note or an `agent.report` that leaves the refusal
  record too. A daemon stopped mid-request sends the batch again, and Dash
  answers `duplicate`.
- **What keeps files.** A network error, a 5xx, any other refusal or an answer
  that is not one result per envelope leaves every file of the batch in place,
  and the daemon retries, waiting twice as long after each failure from 1
  second up to 5 minutes. A key Dash rejects slows it to one ask every 10
  minutes, and it reads the key again for every batch, so pairing the bench
  again fixes it without a restart.
- **Oversized envelopes.** A 413 means a request body is over Mission Control's
  size limit. The daemon does not know that limit and does not measure
  envelopes; it sends the batch again one envelope at a time. An envelope that
  still gets a 413 on its own is set aside like an unreadable file: renamed to
  `.<name>.bad` and logged to `relay.log`, never sent again. The envelopes
  batched with it are delivered as usual.
- **Bad files.** A file that is not valid JSON, or that cannot be read for any
  reason but having vanished, is renamed to `.<name>.bad` and logged to
  `relay.log`; it is never sent. If the rename fails, that is logged once and
  the daemon ignores the file until it restarts.
- **Artifact content.** An `agent.artifact` names its content by hash, and the
  content sits beside the outbox in `<session>/artifacts/<sha256>`. Before it
  posts a batch the daemon asks `HEAD /api/agents/<reporterName>/artifacts/<sha256>`
  once for each distinct hash, remembering the ones Dash holds, and uploads the
  ones it lacks with `PUT` of the raw bytes and the media type in
  `X-Artifact-Media-Type`. A `201` or `200` carries on. A `422`, or a content file
  that is missing or over 2 MiB, never works: the daemon writes a rejected
  `artifact.status` into that session's inbox as
  `<artifactId>.v<version>.status.json`, deletes the envelope and sends the rest.
  An `agent.question` that names such an artifact, in the same batch or in a
  later one while the daemon runs, is answered in its inbox as refused, with the
  issue `The artifact will never arrive.` at the path that names the artifact,
  and set aside, but only once Dash has answered `409` for that question on its
  own and named that artifact in the answer's `artifactIds`, since Dash may hold
  an accepted earlier version of the artifact and take the question. The refusal
  is written first; one that cannot be written is logged and the question is set
  aside all the same, as an unwritable inbox cannot carry an answer either. A
  question is not refused once the agent publishes the artifact again and Dash
  takes it, or while another envelope for the artifact waits in the outbox. The
  hooks' relay refuses such a question the same way, and also catches one whose
  artifact was rejected before the relay started.
  A refused key behaves as it does for the mailbox; a network error, a 5xx, or a
  `409` from the mailbox (content it was told Dash holds is gone, so the confirmed
  hashes are forgotten) keeps every file and retries. A `409` for a batch of
  several envelopes sends them again one at a time, so the envelopes that get
  through are delivered and deleted; one that still gets a `409` on its own keeps
  its file, and the daemon backs off and retries it after the rest. A content hash
  that is not 64 lowercase hex characters is never sent to Dash's content routes;
  the envelope is posted with the batch and Dash refuses it. Uploads use their own client
  with a 60 second timeout; every other request keeps the 30 second one. A content
  file is deleted with the last envelope in its session that names it, and the
  hooks' seven-day pruning of session folders removes any that is left.
- **One sender.** The mailbox forwarder takes the same `relay.pid` claim as the
  heartbeat forwarder before every pass and gives it up when the daemon stops,
  so the daemon and a hooks relay never send the same mailbox at once. While the
  service is installed the hooks' relay stands down, and files wait in the
  outboxes for the daemon.
- **Reader lease.** While it holds that claim the daemon keeps
  `<mailbox root>/readers.d/bench-daemon.json` fresh, rewriting it every 10
  seconds with an expiry 60 seconds ahead, so a writer of an `agent.question`
  can tell the mailbox is read. It deletes the file when it gives up the claim
  or stops, and while Dash refuses the bench key, because questions cannot reach
  Dash then; the next successful pass writes it again. A daemon killed without
  cleanup stops counting once the expiry passes. The folder is not a session,
  and the forwarder never lists it. The format is in the standards package,
  "Session mailbox: readers".

### Bringing answers back and caching "I'm away"

Beside the mailbox forwarder the daemon carries the answers given in Dash back
to the agents that asked, and keeps the owner's "I'm away" flag where the hooks
read it. It does exactly what the hooks' relay does for these two calls (see
`packages/hooks/README.md`), under the same reporter name and bench key, so the
hooks read one format wherever the mailbox is sent from. Both calls are made
only while the daemon holds the single-sender claim (`relay.pid`) that mailbox
forwarding takes, as the hooks' relay does; while another process holds it the
daemon fetches, writes and acknowledges nothing and leaves `away.json` alone,
and it starts asking at its usual pace once it takes the claim.

- **Open questions.** A question is open once the daemon has delivered its
  `agent.question` (Dash answered `created` or `duplicate`, and its id is a
  UUID). It closes when its answer is written, which moves it to the pending
  acknowledgements, or when the agent's own `agent.answer` for it is delivered.
  An artifact version is awaiting its verdict once the daemon has delivered its
  `agent.artifact` the same way, and stops when its `artifact.status` is written
  (also when its session's folder is gone) or Dash refuses the artifact as
  invalid, or after 2 minutes, whichever comes first. The 2 minutes, not the 65
  of a question, keep one lost verdict from making the daemon ask quickly for an
  hour; a verdict that comes later is still written and acknowledged. These sets
  are kept in `relay-open-questions.json` in the hooks' state directory as
  `{"questionIds": [...], "pendingAckIds": [...], "openedAtMs": {"<id>": <epoch ms>}, "awaitingVerdicts": {"<artifactId>.v<version>": <epoch ms>}}`, where
  `awaitingVerdicts` is left out while no verdict is awaited, the same file the
  hooks' relay keeps, so whichever of the two sends next carries on from the
  other. The daemon reads it again each time it takes the claim, treating a
  missing or damaged file as empty, a file without `pendingAckIds` as owing
  none, a verdict key that is not an artifact version as skipped (the rest of
  the file is kept), and a question without an `openedAtMs` entry as opened when
  the file was read (a time it then saves), and replaces it atomically, only
  when it changed, before it deletes the envelope files it delivered. A question
  still open 65 minutes after it opened, the `dash-hooks await` timeout of 3600
  seconds plus a 5 minute margin, is dropped and logged to the relay log, since
  no agent is still waiting for it; the hooks' relay applies the same rule. An
  answer that arrives for it afterwards is still written to the inbox and
  acknowledged. The daemon also remembers, in memory only, the last 1024
  questions it settled, and ignores a late `created` or `duplicate` delivery of
  one of them (or of one whose acknowledgement is pending), so a delayed
  delivery cannot reopen a question whose answer was already written. That
  memory does not survive a restart.
- **Answers.** `GET /api/agents/<reporterName>/inbox` every 2 seconds while any
  question is open, any artifact awaits its verdict or any acknowledgement is
  pending, and every 30 seconds otherwise. The hooks' relay asks every 2 seconds
  for as long as it runs; it keeps running while a question is open, a verdict
  is awaited or an acknowledgement is pending. Delivering the first question or
  artifact, or taking the claim, ends a wait at the 30-second pace at once, but
  never a wait after Dash rejects the key or after a failure. A response may
  hold up to 16 MiB, enough for a full batch of 100 long answers.
- **Writing.** The inbox feed holds answers, `artifact.status` verdicts and
  `artifact.comment` comments, each with the session and the file name Dash gave
  it. Each is checked against its kind's schema and written as that name in
  `<mailbox root>/<session>/inbox/`: built as a dot-named temporary file in the
  inbox, created as needed, with mode 0600, then renamed, so a reader never sees
  half a file. A name that is not `<id>.answer.json`, `<id>.v<n>.status.json` or
  `<id>.comment.json` is logged and skipped. An existing answer or comment file
  counts as already written, so Dash handing one over again is harmless; a
  status replaces the file of the same name, so the newest status for an
  artifact version is the one the agent reads. The content is data, never
  interpreted.
- **Acknowledging.** Only after the rename (or finding the file already there)
  does the question move to `pendingAckIds`, with the file saved, and only then
  is it posted. Every pending id is posted at the start of each answer poll,
  before fetching, and again after writing new answers, at most 100 to a
  `POST /api/agents/<reporterName>/inbox/ack` with `{"ids": [...]}`, each id an
  answer's question id or a status's or comment's envelope id. Each id Dash returns in `delivered` or `ignoredIds`
  is forgotten and the file saved; if the call fails the ids stay pending and
  are posted again on the next poll, even with nothing to fetch. An answer for a
  session whose folder does not exist (ENOENT or ENOTDIR) is logged to
  `relay.log` and acknowledged, and so is an answer that is not a valid
  `agent.answer` but names its question by UUID. Any other error checking the
  session folder or an existing answer file, and a file that cannot be written,
  is logged and left unacknowledged for the next poll. The exact semantics are
  in `packages/hooks/README.md`, "Bringing answers back and caching "I'm away"".
- **Stop requests.** On every answers poll, whether or not a question is open,
  while the daemon holds the claim, it also fetches
  `GET /api/agents/<reporterName>/mailbox/stops`, writes each `agent.stop` to
  `<mailbox root>/<session>/inbox/<envelope id>.stop.json` (dot-named temporary
  file, mode 0600, rename) and acknowledges it with
  `POST /api/agents/<reporterName>/mailbox/stops/ack`. It does exactly what the
  hooks' relay does, so see "Stop requests" in `packages/hooks/README.md` for
  the wire shape and the rules for unknown sessions, files that cannot be
  written and acknowledgement. Stops share the answers' pace, backoff and
  slow-down after a rejected key.
- **Presence.** `GET /api/agents/<reporterName>/presence` every 10 seconds,
  presenting the last `ETag` in `If-None-Match`. The reading is kept in
  `away.json` in the hooks' state directory as
  `{"away": true, "updatedAt": "<time>"|null, "fetchedAt": "<time>"}`, replaced
  atomically with mode 0600. A 304 only renews `fetchedAt`; with no reading yet
  nothing is written, and a failed request, or a failure to write the file,
  leaves the file as it was.
- **Trouble.** A key Dash rejects slows the call to one ask every 10 minutes
  (the hooks' relay halts instead). Any other answers failure backs off,
  waiting twice as long after each from the call's usual pace up to 5 minutes.
  A presence failure does not back off: it is retried at the next 10 second
  interval. Each call logs the start of a run of failures once and its recovery
  once. Answers and presence are asked for apart, and neither
  stops the forwarder.

### Reporting mission status

Beside the mailbox the daemon reports `flight-rules mission status` for the
missions running on this bench, as the hooks' relay does. Read
[Mission status](../../packages/hooks/README.md#mission-status) in the hooks
README for the rules, which are the same here, and
[Mission scope records](../../packages/hooks/README.md#mission-scope-records)
for the records it reads. The daemon reports only while it holds the
single-sender claim, and only when `flight-rules` is found on its `PATH` or in
the user install directories, so a
bench without flight-rules reports nothing. It reports to
`POST /api/agents/<reporterName>/missions` under the same reporter name and
bench key as the mailbox, and a key Dash rejects slows it to one try every 10
minutes. A failure is logged once, with the end of the command's error output,
to the daemon's output and to `relay.log`, and the next snapshot replaces it.

The daemon runs with a service's short environment, not the user's shell
profile. A flight-rules installed through a Node version manager, or one that
needs tracker credentials from environment variables, may therefore fail to run
here, and the logged error says why.

To give flight-rules what it needs, create the opt-in file
`~/.config/dash/bench-daemon.env` (or `$XDG_CONFIG_HOME/dash/bench-daemon.env`):

```sh
# Variables for `flight-rules mission status` only.
GITHUB_TOKEN=<github-token>
JIRA_EMAIL=<jira-account-email>
JIRA_API_TOKEN=<jira-api-token>
PATH=/home/<user>/.nvm/versions/node/<version>/bin:$PATH
```

- **The `gh` login.** The daemon runs `flight-rules mission status` with
  `FLIGHT_RULES_GH_LOGIN=off`, so it does not start using the `gh` login of the
  person who owns the computer without anyone choosing that. A value in this
  file, or a non-empty one in the daemon's own environment, replaces it, and the
  file wins over the environment. To turn the login on, add a line such as
  `FLIGHT_RULES_GH_LOGIN=on` to this file. A flight-rules that does not read the
  variable ignores it.
- **Format.** `KEY=value` lines, with blank lines and `#` comment lines
  allowed. A value is everything after the first `=`, trimmed, with one pair of
  surrounding quotes removed. Nothing is expanded, except that `$PATH` (or
  `${PATH}`) inside the `PATH` line stands for the daemon's own `PATH`. A bad
  line refuses the whole file, and the log names only its line number.
- **Where the values go.** They are laid over the daemon's environment for the
  `flight-rules mission status` command and nowhere else: not for the daemon's
  own requests, and not into its own environment. When the file sets `PATH`,
  the daemon looks for flight-rules in those directories (absolute ones) first.
  Anything the command prints is stripped of the file's values, replaced with
  `[redacted]`, before it is logged or reported, including the values' JSON
  string-escaped forms. The same applies to the mission status snapshot sent to
  Mission Control, so text in a status that matches a file value is hidden
  there too. When that leaves a snapshot unreadable (a value that matches a
  number in it, say), the report is dropped and the log gives a fixed reason,
  never the value or the parser's error text. Values shorter than 6 bytes are
  not stripped, so ordinary short output such as `true` or `1` is not mangled.
- **Permissions.** The daemon refuses the file, and logs why once, unless it is
  a regular file owned by the user running the daemon whose mode has no bits
  beyond `0600`. A symlink is refused. Run `chmod 600` on the file. A refused
  file counts as absent, and so does a missing one.
- **Reload.** The file is checked on every pass and read again when its
  modification time or size changes, so editing it needs no restart.

## Installing from a release

Each release of the daemon is a GitHub release tagged `bench-daemon-v<version>`
with binaries for macOS and Linux on amd64 and arm64, a `checksums.txt`, its
signature `checksums.txt.sig`, and `install.sh`. The root `v*` releases belong to the web apps, so the script looks
for the newest `bench-daemon-v*` release itself:

```sh
curl -fsSL https://raw.githubusercontent.com/Good-Ground-Collective/dash/main/apps/bench-daemon/install.sh | sh
```

It verifies `checksums.txt.sig` with `ssh-keygen` against the release signing
public key pinned in the script, then checks the download against the now
trusted `checksums.txt`, and puts `bench-daemon` in `~/.local/bin`. It refuses
to install when `ssh-keygen` is missing or the signature does not verify. Set `BENCH_DAEMON_INSTALL_DIR` to put it elsewhere and
`BENCH_DAEMON_VERSION` to a tag such as `bench-daemon-v0.1.0` to pick a
release for a fresh install. The install directory must be on a filesystem
that supports hard links. The installer refuses an occupied destination,
including a dangling symlink. To update an existing Dash bench, run that
installation's `bench-daemon update` command so its verifier controls the
replacement. For a fresh install, pair the bench and install the service:

```sh
bench-daemon pair --api-url <url>
bench-daemon install
```

The service runs the binary at the path it was installed from, so run
`bench-daemon install` again after moving or upgrading it.

## Updating

An installed service keeps itself current from the `bench-daemon-v*` releases.
About a minute after it starts, and then about every hour, it asks GitHub for
the newest release. When that is newer than its own version, it downloads
`bench-daemon-<os>-<arch>`, `checksums.txt` and `checksums.txt.sig` from the
release, refuses the release unless the signature verifies against the pinned
release signing key, refuses the binary unless its SHA-256 matches
`checksums.txt`, writes it beside the
installed binary and renames it into place. A rename is atomic, so a crash
mid-update leaves the old binary runnable. The daemon then stops the way it
does on SIGTERM, saving the heartbeat cursors and the metrics backlog, and exits
cleanly; launchd or systemd restarts it on the new binary, and `bench.info`
reports the new version to Dash. A missing or bad signature, a mismatched
checksum, a release without the binary for this operating system and
architecture, or a failed swap is logged and recorded in `update-check.json`,
and the running version carries on; the next check tries again, waiting longer
after each failure.

Release owners can optionally add an ML-DSA-65 signature before any client
requires it. Keep the private seed under separate release-owner custody, outside
CI and the repository. Independently authenticate the raw ML-DSA-65 public key
and provision its base64 encoding as the Actions variable
`BENCH_DAEMON_MLDSA_PUBLIC_KEY`.

For each release, the release owner independently builds and approves the exact
version's artifacts and `checksums.txt`, checks the manifest against the approved
artifacts, and signs its exact bytes outside CI:

```sh
go run ./cmd/release-signature sign private-seed checksums.txt checksums.txt.mldsa65
go run ./cmd/release-signature verify trusted-public-key checksums.txt checksums.txt.mldsa65
```

The signer creates its output exclusively and will not overwrite an existing
file. Choose a new output filename or move a previous signature aside before
signing again; keep the private seed and approved manifest intact.

Replace the Actions variable `BENCH_DAEMON_MLDSA_SIGNATURE` with the base64
encoding of that raw detached signature for every release. The release build
recreates the manifest and verifies the supplied signature against it and the
independently trusted public key before publishing. A stale signature, an invalid
key, a mismatch, or a missing member of the pair stops the release. The build
must reproduce the approved manifest byte for byte; differences in source,
version, toolchain, or artifacts require investigation and a newly approved
signature. The existing SSH signature remains required. The additional asset
`checksums.txt.mldsa65` is a raw ML-DSA-65 signature with context
`bench-daemon-release`. The production daemon and shell installer continue to
use the pinned SSH key. The public key supplied to the release job verifies the
packaged signature and has no effect on an installed client's trust.

The installed-client rehearsal builds two daemon versions with disposable SSH
and ML-DSA public keys and a loopback release source. Run
`go test ./cmd/bench-daemon -run TestInstalledBridgeRequiresBothManifestSignatures`
from `apps/bench-daemon`. Each candidate requires both signatures over the same
manifest before installing a binary. The test runs the installed daemon's
`update` command and restarts it after each accepted or rejected update.

Shipping a production bridge requires a reviewed client build with authenticated
release and recovery public keys, a durable policy floor that survives restart
and rollback, and a demonstrated recovery path. [Track the rollout in #639](https://github.com/Good-Ground-Collective/dash/issues/639).

For local packaging, set `BENCH_DAEMON_MLDSA_SIGNATURE_FILE` and
`BENCH_DAEMON_MLDSA_PUBLIC_KEY_FILE` to files containing the detached signature
and trusted raw public key, and set `BENCH_DAEMON_SIGNING_KEY_FILE`. Keep all
input files outside `dist`, including symlinks into it: packaging rejects them
before replacing that directory. With neither
ML-DSA input configured, packaging retains its current behavior, including
unsigned development builds.

The signature is an OpenSSH SSHSIG signature (ed25519, namespace
`bench-daemon-release`) over `checksums.txt`. The public key is pinned in
`internal/selfupdate/release-signing-key.pub`, embedded in the daemon, and
repeated in `install.sh`; a test fails when the two differ. The release job
signs with the private key in the `BENCH_DAEMON_RELEASE_SIGNING_KEY` Actions
secret, and `bin/build-release` verifies the signature against the pinned key
before anything is published, so a secret that does not match the pinned key
stops the release. `checksums.txt` starts with a comment line,
`# bench-daemon-v<version>`, naming the release; it is signed with the rest, and
the daemon and `install.sh` refuse a `checksums.txt` whose first line is not the
tag being installed, so a signed file copied from an older release into a newer
tag is not accepted. The line is a comment to `sha256sum` readers, so the
per-asset lines are unchanged. Daemons from before signature verification was
added do not verify signatures, so the first signed release still installs on
them; every daemon from the first signed release on refuses an unsigned
release.

- **Only a service updates itself.** The launchd plist and the systemd unit set
  `BENCH_DAEMON_SERVICE=1`, and `run` replaces itself only when it sees it. A
  `bench-daemon run` started in a terminal never does, and neither does a
  development build, whose version is `dev`.
- **On demand.** `bench-daemon update` runs the same path now, and
  `bench-daemon update --check` only says whether a newer release exists. A
  running service switches to a binary installed this way at its next check.
- **Turning it off.** Set `"autoUpdate": false` in the daemon's config file,
  `config.json` in the `bench-daemon` directory of your config directory (the
  file `bench-daemon pair` writes). It is read each time the service starts, so
  restart the service after changing it. `bench-daemon pair` and
  `bench-daemon install` keep it; `bench-daemon unpair` removes the file and
  with it the setting. `bench-daemon update` still works on demand.
- **What `status` shows.** The version and the last check, kept in
  `update-check.json` beside the metrics backlog.

## Where a task's clone comes from

A task with a repository works in a worktree of a clone the machine already has,
one whose `origin` is that repository on GitHub. The bench looks first at the
folders of the missions open now. While it runs it also notes those clones, at
start and then every minute, so it still finds one after its mission has ended.
It keeps the 50 seen last in `tasks/clones.json` in the daemon's state folder,
beside the task ledger, and uses the most recently seen one that still fits. A
remembered clone that was moved or deleted, or whose `origin` now names another
repository, is passed over, and with no other the task fails with `no_clone`.

Only the mission records of your own sessions add a clone. A task's run keeps
records of its own, which are not read, and nothing inside the task folders is
remembered.

## Running an agent's task

Each task runs in [a container of its own](#running-tasks-in-containers), unless
it is a mission marked to run on the host, which a Mac allows. What this section
says of the bench's own account, files and settings is about a run on the host.

A run is given the credentials Dash hands out for it, in place of the Claude
Code, `gh` and git logins of the bench. The limits of that are set out below. A
task Dash assigns to an agent runs as that agent, with the agent's Claude token
and, when the agent has a GitHub identity, a token of its GitHub App. A task
with no agent is a personal run: it runs as the person who started it, with
their Claude token and, when Dash serves it, a token of their linked GitHub
account. A personal run with no GitHub goes on without it, and the daemon logs
that it has no GitHub access. A mission or a preparation chat on a Jira
objective is also given the agents' [Jira login](#a-runs-jira-login) when Dash
serves one.

The daemon fetches the credentials before it makes the task's folder or runs git
for it, including each time a chat is resumed. While Dash cannot be reached,
does not answer in time or answers with a server error, the daemon asks again,
up to five times in all with growing waits, which can take nearly three minutes
when Dash does not answer. A refusal is not asked again. A task whose
credentials cannot be fetched fails with `credentials_unavailable`, and no
runner starts.

Mission Control can revoke a run's credentials while the run lasts. The bench
hears of it in the answer to its next lease renewal or update, about every 30
seconds, or when it asks for credentials and is refused. It removes the run's
token files at once, asks the runner to stop, kills the runner's process group if
it has not stopped after the grace, and reports the task failed with
`credentials_revoked`. A revocation heard while the task is being prepared ends
it the same way, and no runner starts. An owner's cancel wins over a
revocation, and a runner that had already finished keeps its result.

A research task's folder, a worktree or an empty scratch folder, is removed when
the task ends, without saving what is in it. That includes a task on the host
that a daemon stops as it stops itself. One whose daemon died without doing that
still has its worktree at the next start, which saves the unsaved work first, as
a chat's is, and its `daemon_restarted` result says where. The exception is a
worktree this version made whose clone is not there then, as it was deleted or
its disk is not mounted: it is removed, unless an earlier start already tried to
save it and failed.

A chat's or mission's folder holds work that may not be pushed, so it is removed
only once Dash has accepted a result that ends the chat. Otherwise the folder stays, recorded with
its session and totals, and the chat carries on in it when Mission Control
offers it again. That covers a chat that went idle, a lost lease, a result that
could not be delivered and a stopping daemon. It also covers results that
Mission Control answers with a resume when it has revoked the chat's
credentials, whether or not the bench heard of it: `credentials_revoked`,
`credentials_unavailable`, `claude_auth_failed` and a cancellation the owner did
not ask for. A kept folder is removed once Dash no longer lists its chat as
open, or seven days after the chat last ran. A chat that was running when the
daemon stopped counts from the restart. The bench leaves a task it is offered
alone while an earlier life of that task is still running on it.

Before the bench removes a chat's or mission's worktree, it saves the work that
exists nowhere else: uncommitted and untracked files, and commits no branch, tag
or remote-tracking ref reaches. Ignored files are not saved. The work goes on a
local branch of the clone, `dash-task/<task id>`, which is never pushed. A
staged version that is neither its file's nor the last commit's, an earlier save
and the commits of a half-done merge or rebase go on branches named after it. A
worktree inside the folder gets branches of its own,
`dash-task/<task id>-worktree-<path>`.

The next save moves `dash-task/<task id>`, or deletes it when the folder holds
nothing unsaved, and does the same with the branch of a worktree that is inside
the folder again. An earlier save that nothing else reaches then goes on a
branch beside it. The bench never deletes the branches beside it.

Commits only the worktree's reflog still knows, such as amended or reset ones,
or the originals of commits GitHub made again, go on a ref that is no branch.
`git branch` does not list it, a push does not send it unless you name it or use
`--mirror`, and a resume does not start from it. To look at it, run
`git log refs/dash-task/<task id>/reflog` in the clone. A worktree inside the
folder has its own, `refs/dash-task/<task id>-worktree-<path>/reflog`.

Saving runs no hook, filter, signing or file system monitor, and needs no git
identity. git may still normalise line endings as your settings and the
repository's attributes say.

With no filter run, a repository that uses Git LFS or git-crypt has a limit. A
file git reads while saving is stored as it is in the folder: the whole file and
not its LFS pointer, or decrypted content and not encrypted. git reads a file
that was changed, and can also read an untouched one, such as one written in the
same second as git's index, which is normal for a fresh checkout. So a task that
changed nothing can leave a saved branch. A file git does not read stays as it
was committed, so one branch can hold a mix. The bench never pushes it.

A chat with a repository keeps its session when it expires. When it is resumed
and has a saved branch, its new folder starts at the last commit below that
branch that the bench did not make, and the saved files come back as uncommitted
changes. So the bench's own commits, with their unfiltered content, are not in
the history the run commits on and pushes, and the filters run when it adds
files. Work saved before a first commit comes back on the remote's default
branch. The saved branch stays where it is until the next save.

With no saved branch, the new folder starts at the remote's default branch. That
is so when all the task's work was committed on another branch, or pushed. Its
commits stay there, but the new folder does not start from them.

When a task checked out its saved branch and committed on top of it, and no
other branch, tag or remote-tracking ref reaches those commits, a resume starts
below the bench's commit all the same. The changes of the task's own commits
come back uncommitted. The commits stay on the saved branch until the next save,
which moves them to a branch beside it unless something else reaches them by
then.

A resume brings back edits, deletions, new files, modes and links, and a file
that was half merged with its conflict markers. A changed submodule pointer
comes back staged. It does not bring back:

- a merge or rebase that was under way, or what else was staged;
- ignored files that were not added to git;
- worktrees inside the folder;
- a repository inside the folder that was clean and fully pushed;
- the branch the task had checked out. The folder comes back on a detached HEAD,
  so after a new commit, `git push origin <branch>` succeeds without sending that
  commit. The next save keeps it.

Two details can differ. A file with CRLF line endings under `text=auto` comes
back with LF. On macOS, a rename that changes only the case of letters is
undone.

A resume runs the repository's filters on the saved files. A filter that also
changes content its own clean step did not write can garble them, in files the
task did not touch too. Git LFS and git-crypt are documented to leave such
content alone, but the bench has not been tested with either.

If the saved work cannot be brought back, or that takes more than 15 minutes, the
resume fails, the half-made folder is removed, and the log names the branch the
work is still on.

Unfiltered content can still leave the clone in three ways:

- The clone has no filter configured when the run commits. git then stores the
  files as they are in the folder.
- Someone pushes a saved branch, or commits built on one or taken from one.
  `git push --all` and `git push --mirror` push every saved branch, as does
  naming one.
- The repository has a filter that also changes content its own clean step did
  not write. An ordinary commit and push by a resumed run can then publish
  unfiltered content.

The bench keeps the folder, logs why and tries again later when it cannot save
everything. That happens when:

- the clone cannot be found, or the folder is no longer the worktree it was;
- the clone's record of the task's worktree, or a submodule's repository, is
  damaged;
- the saved branch is checked out outside the task's folder;
- a submodule that was never checked out is in conflict;
- a submodule or another repository in the folder has uncommitted work;
- such a repository, or a submodule that was since removed or deinitialised,
  has a commit its remote-tracking refs lack, its stashes and reflogs included. A
  clean one can have such a commit too: a shallow clone of a tag, or a submodule
  whose remote has a tag on a commit that no branch reaches;
- a clean repository in the folder uses a filter that changes its files, and git
  reads one of them again;
- a file that git has to read cannot be read;
- git could wait for ever on a file it reads its rules from: a `.gitignore` or
  `.gitattributes` anywhere in the folder, or `info/exclude` or
  `info/attributes` in the git folder, that is a named pipe, a socket or a
  device, or a link to one. The save then fails before git reads the folder. No
  new folder is made in a clone with such an `info` file either;
- a path in the folder is too long for the system to open, also in an ignored
  folder;
- the save takes more than 5 minutes. git and everything it started are stopped.
  A chat's is tried again every hour, and a research task's when the daemon next
  starts. Each try can leave a part of a large file in the clone, as
  `tmp_pack_*` or `tmp_obj_*`, which `git gc` clears after two weeks.

A save during clean-up runs on the loop that polls Dash, so the bench claims
nothing new and cannot stop until the save ends. That takes at most those 5
minutes for each folder, after any wait for another task that is adding or
removing a folder of the same clone. A boxed chat's save runs beside the
polling, one at a time, so the bench goes on claiming. It still can't stop until
the save under way ends.

A repository started in a folder that holds tracked files has its files saved
with the rest, and keeps the folder only for such a commit. A version that is
only staged in that repository is not saved.

A boxed task, one that runs in a container, gets a clone of its own in place of
a worktree. The new folder has its own `.git`, with the
history of the default branch and the task's own saved work, and nothing else of
your clone: no other branch, stash, setting or hook. Its `origin` is the GitHub
address. A task with no repository gets an empty folder. Your machine never runs
git in that folder or reads a file of it, so making and saving the clone need the
container engine. Deleting the folder of a boxed task stops after 2 minutes, and
what is left goes at a later clean-up.

The work of a boxed chat is saved on the same branch, `dash-task/<task id>`, of
your clone. That branch checks out as one note, `SAVED-BY-DASH.txt`, so that
nothing the task wrote runs when you check it out. The work is below it. To see
what changed in the files:

```sh
git show --format= -m --first-parent dash-task/<task id>^1
```

To see what was staged, and the commits, stashes and annotated tags that are on
no remote:

```sh
git log -p --diff-merges=first-parent dash-task/<task id>^1 --not --remotes
```

A resume brings back branches, tags, stashes, the branch that was checked out,
what was staged and the files. The limits:

- A merge, rebase, cherry-pick, revert or bisect under way is dropped on resume,
  while its files and commits are kept. A file in conflict comes back as it was,
  conflict markers and all, but not staged. Each of its staged versions is kept in
  a commit.
- A `git am` that has stopped keeps the folder until it is finished or aborted,
  as its patches are in no commit. So does one in a linked worktree or in a
  repository inside the folder, unless that repository is ignored.
- Submodules are not checked out again. One at a commit that was not staged comes
  back with that commit staged. If another commit of it was staged, that is kept
  in a commit. One added but not staged comes back only when `.gitmodules` names
  it.
- Files only marked to be added (`git add -N`) come back untracked, unless they
  are ignored.
- Symbolic local refs come back as plain branches.
- Linked worktrees are not made again. What was committed or staged in them is
  kept as commits, and so are the files of those inside the folder. Other files
  of a linked worktree outside the folder, for example in `/tmp`, cannot be read
  and are lost.
- A repository inside the folder is not kept. The save fails, and the folder
  stays, when that repository has uncommitted work or a commit that is not pushed
  to a network address. The text of an annotated tag made in it, and a ref on
  something other than a commit, are lost without failing the save.
- Ignored files are not saved, a repository in an ignored folder included. The
  clone's settings and reflogs are not kept.
- Git LFS objects are not saved. A file that was checked out keeps its content,
  and other commits have only the pointers.
- A file with CRLF line endings under `core.autocrlf` or `text=auto` comes back
  with LF, its content otherwise the same. Binary files come back as they were.
  Attributes convert files as in any commit: `eol=crlf` brings an LF file back
  with CRLF, and `ident` rewrites the text inside `$Id: ... $`. The note does not
  say so.
- A single file over 1 GiB, or more than 2 GiB of work to save, keeps the
  folder. So does history the task fetched only in part, as with
  `git fetch --depth`, a file that is not ignored and that its owner may not
  read, and a linked worktree with changes that was moved without git.
- A task that damages its own `.git` on purpose (changed permissions, edited or
  truncated files, forged refs) can lose its own work without an error.

Only commits that the bench itself fetched from GitHub count as pushed: the
default branch, as your clone last saw it. Nothing the task's clone says of its
remotes counts, since the task can change that. So a chat that pushed its branch
still gets a saved branch, and resumes on its own branch. So does one that only
fetched another branch.

For a repository inside the folder the bench has only that repository's word. A
commit there counts as pushed when a remote-tracking ref has it and the remote
fetches from and pushes to network addresses: `https`, `http`, `ssh`, `git` or
`host:path`. A path, `file:`, a remote helper, `localhost` and loopback addresses
do not count. An address changed after a push cannot be seen, so the note tells
of every such repository. The exception is a submodule at the commit that the
checked-out commit records, from which nothing was pushed by its reflogs.

The note in the saved commit says when a merge, rebase, cherry-pick, revert or
bisect was under way, or there were conflicts, files only marked to be added,
symbolic refs, linked worktrees, a linked worktree outside the folder, a
repository inside the folder, a submodule at a commit that was not staged, Git
LFS objects or lost CRLF line endings. It says nothing else: not of ignored
files, settings, reflogs or the size limits. There is a note only when something
is saved. Each of these causes a save by itself, except lost line
endings and a linked worktree inside the folder with nothing unsaved. The note
goes with the saved branch when a later save finds nothing unsaved, as after a
resume that brought back no other work.

Some things are lost with no note:

- Branches, lightweight tags and the checked-out branch, when they are at commits
  the default branch has and nothing else is unsaved. The chat then resumes on
  the default branch, with none checked out.
- The name of a new branch with no commit, when there are no files.
- A submodule checkout with nothing unsaved. It is not made again, and an
  annotated tag made in it is not kept.
- What is in a folder named `.git` that is no repository, when no other file is
  beside it.

The Claude and GitHub tokens reach the runner through its environment. The
GitHub token also goes in a token file, and a Jira token only in one, both
described below. None of them is written to the ledger or the start line, and
the daemon masks them in everything it relays from the runner: the chat's text,
deltas and tool lines, the models and slash commands its session offers, the
model it runs on, the answer and the errors. It masks every token it has fetched
since it started, so a resumed chat does not repeat one that an earlier runner
held.

A run also writes to its mailbox and heartbeat outbox: its answer document,
permission prompts, questions, artifacts and notes. The daemon masks the same
values there. It rewrites each mailbox file and the artifact content it names,
before sending it and again when the run ends, and masks each heartbeat as it
sends it.

The daemon remembers the values only while it is running, so this masking has two
gaps, tracked in
[#1287](https://github.com/Good-Ground-Collective/dash/issues/1287):

- After a daemon restart, the heartbeats a run left unsent, and any of its
  mailbox files not yet rewritten, are sent unmasked.
- What the `dash-hooks` plugin sends while it holds the relay claim never passes
  through the daemon's masking.

Each run has a folder of its own, `<task id>-<random hex>/`, readable by the
bench's account alone. For a run in a container it is in `run-tokens/` in the
daemon's state folder, and for a run on the host in `.tasks/` under the mailbox
root. The daemon removes it when the run ends, and at its next start removes any
it was not running to remove.

- **gh.** `GH_CONFIG_DIR` points at an empty `gh` folder in the run's folder, so
  `gh` does not read the logins in the bench's `gh` config. A run with no GitHub
  also gets `GH_TOKEN=no-github-access`, a placeholder GitHub refuses, so that
  `gh` does not fall back to a token it saved in the system keychain.
- **git.** The run's environment empties git's list of credential helpers. With
  a GitHub token the list then holds one helper, for `https://github.com`, which
  reads the run's token file. An empty `GIT_ASKPASS` keeps git from asking an
  askpass program for a login. On the host, your other git settings, such as
  your name and email, still apply. A run in a container is given only your name
  and email.

A GitHub token expires, and a chat or a mission can outlast it. The daemon writes
it, and nothing else, to `github-token` in the run's folder, and gives the path
to that run's runner as `FLIGHT_RULES_GITHUB_APP_TOKEN_FILE`, which flight-rules
and the git helper read each time they need a token. When less than ten minutes
of an agent's token remain, or fifteen of a person's, the daemon fetches a new
one, masks the new value as it does the first and renames it over the old file.
One fetch answers all of a run's logins, and each is taken on its own.
`GH_TOKEN` keeps the token the run started with, so a plain `gh` call outside
flight-rules may lose access once that token expires. A fix is tracked in
[#1289](https://github.com/Good-Ground-Collective/dash/issues/1289).

GitHub revokes a person's old token when it is refreshed for another of their
runs. A run can then hold a dead token until its next check, about 30 seconds
later, or a minute after a failed or unhelpful one. If the person's GitHub access
is gone by then, the daemon removes the GitHub token file, logs it and lets the
run go on. It keeps asking, and writes the file again if access comes back.

### A run's Jira login

The daemon writes a Jira token to `jira-token` in the run's folder, readable by
the bench's account alone. Every run, with a Jira login or without one, is given
that path as `JIRA_OAUTH_TOKEN_FILE`. flight-rules reads the file each time it
calls Jira and looks for no other login. Without the file, flight-rules fails
instead of using a Jira login saved on the bench. A run with a login also gets
`JIRA_CLOUD_ID` and `JIRA_HOST`, and `JIRA_REPORTER_ACCOUNT_ID` when Dash knows
the account of the person who started it. The token is never put in a variable.

A run with a Jira login also gets a
[flight-rules config](#running-a-mission) that names Jira as its tracker.

When less than ten minutes of the token remain, the daemon fetches a new one,
whether or not the run has GitHub. When the answer holds no login, the earlier
file stays until its token has expired and is then removed. The daemon keeps
asking, and writes the file again if a login comes back. A run that started with
no Jira login gets none for the rest of that runner's life. When Dash said why,
the daemon logs it once at the start. A Jira answer the bench cannot use counts
as no login, and leaves the run's other logins as they are.

No run inherits the daemon's Claude, Anthropic or GitHub credential variables,
`ANTHROPIC_BASE_URL`, the `CLAUDE_CODE_USE_*` model provider switches, the
variables that point `gh` or git at another login or config, or a variable whose
name starts with `JIRA_`, `ATLASSIAN_` or `CONFLUENCE_`.

The daemon cannot override what Claude Code reads from its own settings. So it
takes no tasks while the Claude user settings, `settings.json` in
`CLAUDE_CONFIG_DIR` or else in `~/.claude`, set `apiKeyHelper` or a non-empty
`env`, or cannot be read as a JSON object. It reports why to Dash, and checks
again on each poll. The check covers the user settings only, not a repository's
`.claude/settings.json` or managed settings.

Emptying git's helper list needs git 2.31 or later, since an older git ignores
the setting. So the daemon takes no tasks while the first `git` on a run's
`PATH` is older, is missing or will not say its version, and reports why to
Dash. It checks again on each poll, and before it starts each task, which fails
with `toolchain_missing` when git has changed since it was claimed. A git
upgraded in place clears by itself at the next poll. A newer git installed in
another folder does not, since the folder of the recorded git comes first on a
run's `PATH`: run `bench-daemon install` again. A git that passed is asked again
after an hour, or as soon as its file changes.

A run on the host is not fully isolated: it runs under the same OS account as
you and every other such run.
git over SSH still uses that account's keys, git may read its `~/.netrc`, a run
that sets out to can read a token `gh` saved in the system keychain, and a
flight-rules GitHub App key configured on the bench stays readable. Emptying the
helpers leaves the rest of the bench's git config in place, so an
`http.<url>.extraHeader` or `http.cookieFile` setting, or a login written into a
clone's remote URL, is still sent. A login or a token that the owner's shell
startup files export, such as `~/.zshenv`, may reach the commands a run starts
through that shell. A Jira login saved on the bench is kept from flight-rules by
`JIRA_OAUTH_TOKEN_FILE`, not from a run that reads it itself.

Two of the bench's Claude logins also stay in reach. Claude Code does not pass
`CLAUDE_CODE_OAUTH_TOKEN` to
[a `claude` started from a hook or a Bash command](https://code.claude.com/docs/en/env-vars),
so that one can use a login saved on the bench. And while the bench is signed in
to a Claude apps gateway, Claude Code
[uses the gateway's token](https://code.claude.com/docs/en/authentication#authentication-precedence)
in place of the one the run was given.

The `.tasks` folder cannot be listed, which keeps a run on the host from coming
across another run's token, but the account could change the folder's mode back.
The account can list `run-tokens/`, so a run on the host can see the token
folders of runs in containers. A container is given only its own run's folder.
A Mac engine that shares files with its virtual machine, such as Colima, may not
mount a folder whose parent cannot be listed.

An agent's run turns on the agent's plugins and turns off every other plugin the
bench has on, keeping `dash-heartbeats@dash` so Dash can follow it.

The plugins and MCP servers of a bench carry the connector credentials of the
person who paired it, such as Slack, Gmail and Jira. So a personal run started
by anyone else, which Mission Control marks `restricted`, turns off every plugin
but `dash-heartbeats@dash` and loads only that plugin's MCP server: no user,
local or project MCP server, no other plugin's and no claude.ai connector. The
pairer's own personal runs are not restricted.

The daemon names what to turn off and which server to load on the runner's start
line. The runner gives both to Claude Code, the server under a strict MCP
configuration, and confirms what it gave. Only its `ready` line may come before
that. The start line carries the opening question, and the daemon sends the run
no further message from its owner until the confirmation. A runner that confirms
something else, writes anything else first, or has not confirmed within a minute
is killed, and the run fails with `runner_error`. The start line of a restricted
run is of a newer protocol version, so a runner that does not know the
restriction refuses it and never starts Claude.

A bench with a
[`managed-mcp.json`](https://code.claude.com/docs/en/managed-mcp) cannot run a
restricted run: Claude Code exits at startup, and the run fails.

The restriction does not block everything of the pairer's:

- A plugin that managed settings turn on stays on, though its MCP servers are
  not loaded.
- The rest of the bench user's settings still applies: their hooks, commands,
  agents, skills, `CLAUDE.md`, permission rules and output styles. So do the
  repository's own settings, hooks and `env`. The user settings' own `env` does
  not reach a run, since a bench that has one takes no tasks.
- A run on the host has the bench's OS account. It can read `~/.claude.json`,
  and it can start another `claude` from Bash, which loads the pairer's plugins and servers.

A chat resumed restricted after an earlier life that was not may still list a
tool whose server is gone. The server is not started, and a call never reaches
it.

## A run's own state folders

Every task run, a chat's and a mission's too, gets a mailbox root and a hooks
state root of its own, so it shares neither with any other run or session on the
bench. They sit in the daemon's state folder, all readable by the bench's account
alone:

```text
bench-daemon/runs/ledger.json
bench-daemon/runs/<task id>/state/agentic   the run's AGENTIC_STATE_DIR
bench-daemon/runs/<task id>/state/dash      the run's DASH_STATE_DIR
```

Interactive sessions keep using the bench-wide roots. So do the token folder of a
run on the host and a run's flight-rules config, which the daemon writes, and the
daemon's own files.

The daemon sends what each run leaves in its roots as it sends the bench-wide
mailbox and outbox, while it holds the single-sender claim, and writes the run's
answers, artifact statuses, comments and stops back into the run's inbox. It
keeps the reader lease, the "I'm away" flag and the mission memory in the run's
roots too. The `bench-daemon.json` it writes there names `/`, which exists on
the bench and inside a container, so the hooks of a run never start a relay of
their own.

A run can write anything in its roots, so the daemon treats them as untrusted.
It never follows a link out of a run's folder, nor one put in place of the
folder itself, reads only regular files of a bounded size, and keeps one run's
broken files from holding up another's. It holds at most 4 MiB of a run's
envelopes for one request, a larger one going alone. An answer, status, comment
or stop for a session whose run's folders cannot be checked is left
unacknowledged, so Dash hands it over again. A run that has a link or a file in
place of its mailbox holds up only the sessions it announced, and counts as not
having any other.

- **Lifetime.** The roots are recorded in `ledger.json` before they are made. A
  resumable chat keeps them, with its folder, for as long as the workspaces'
  ledger keeps the chat. When a task ends, however it ends, the daemon sends what
  is waiting and then removes the roots. That includes the metrics a tee started
  by the run still holds.
- **What cannot be sent.** While Dash is unreachable the roots stay, across
  restarts. Seven days after the task ended the daemon makes a last try: it goes
  on sending for as long as less and less is left, or more artifact content
  arrives, and gives up after thirty minutes without getting any further, or
  after a day in all. It then logs what was never sent to its output and
  `relay.log`, and removes the roots. While another process holds the claim to
  send, they stay. That time does not count, and the thirty minutes start again
  once the daemon has the claim back. A run folder that cannot be opened, or
  that a link has replaced, is logged and removed after the seven days too,
  without another try.
- **Deletion.** Removing a run's folder renames it to `runs/.removed-<random>`
  and drops the run from the ledger. When that fails the daemon tries again
  every minute, and sends nothing more for the run once it has logged what was
  never sent. The renamed folders are deleted in the background, so a run that
  left a great many files holds up no other. What cannot be deleted is logged
  and tried again, and a restart carries on with what is left.
- **Left behind.** Roots a killed daemon left are forwarded at the next start,
  and removed once the sweep has found their task ended.
- **Chats started before.** A chat on the host that already had a session when
  the daemon learned to do this keeps the bench-wide roots until it ends, since its files
  and heartbeat numbering are there.

In every run's roots, a link in place of an outbox, of an outbox file or of the
session folder above it is never followed, even one that stays inside the run's
folder. It is logged, and does not count as waiting to be sent.

### Boxed runs

A run that works in a [container](#running-tasks-in-containers) is marked as
boxed, and stays so. The mark is kept in `ledger.json` and in `runs/<task id>/boxed`,
beside the folders the run can write, and the daemon takes nothing about who
such a run is, or where it works, from the run itself:

- **Sessions.** Only what names one of the sessions bound to the run is sent,
  and it is given answers and stops for no other. Before a session is bound its
  files wait. The first file refused is logged. A session the runner names that
  another run holds or held, or that the bench-wide roots have files of, is not
  taken as the run's, nor is any new one once the run holds 100 sessions, unless
  Dash named it in the assignment. An answer the run writes itself is sent only
  when it withdraws a question, since nobody sits at its terminal.
- **Task.** A message or heartbeat whose payload names another task than the
  run's own, or a null one, is not sent. One that names no task is. A message
  held back for its task leaves no refusal record: a tool copies the task id the
  run was given, so only a forged id is affected.
- **Services.** Requests for services are answered only in the folders of the
  sessions bound to the run. Before a session is bound they wait. Those in any
  other folder are never answered, which is logged once.
- **Mission notes.** A note is sent only when it is for the mission the task
  was assigned, and none when it was assigned none. `remember` answers `refused`
  for any other. An `agent.report` needs no mission.
- **Missions.** The run is kept the notes of the mission its task was assigned,
  and any other copy in its folder is deleted unread. Its status is taken in the
  owner's own clone, for the assigned mission, while one of its sessions is at
  work and it has left a scope record, which is not read.
- **Metrics.** The runner inherits no `OTEL_*` setting from the daemon, nor
  `CLAUDE_CODE_ENABLE_TELEMETRY`, and a tee's folder and process id in the run's
  roots are ignored.
- **Containers.** The run's roots are ended, and so removed, only once its
  containers and network are known to be gone. A removal that fails is logged
  once and tried again at most once a minute, and the task is not claimed again
  while one is under way. A daemon that restarts tries again. A resumable chat
  keeps its roots as any other does.

## Running a mission

A mission is a chat that drives an epic or an initiative with flight-rules. The
owner gives the bench a number of slots, two when Dash does not say, and a
mission takes one more than the tickets it works on at once, while every other
task takes one.

The runner is told which mission to keep going, and each of its lives gets a
flight-rules config of its own, in `mission-config/` inside the hooks' state
directory, that sets how many tickets to work on at once. `FLIGHT_RULES_CONFIG`
points at it, so it takes the place of a repository's `flight-rules.local.md`.
The daemon looks for `flight-rules` beside Node, claude and git, on its `PATH`
and in the usual user install directories, and fails a mission on a bench that
has none.

Each life of a run with a Jira login gets such a config too, a preparation
chat's as well as a mission's. It sets `tracker: jira`, `jiraHost` and
`jiraCloudId`, and `jiraProject`, `jpdProject` and `repo` when Dash names them.
`maxTicketsInFlight` is set for a mission alone. A chat with Jira does not fail
on a bench that has no `flight-rules`.

A mission that is paused, or waiting on background work, writes nothing for as
long as that lasts, so its runner has no silence limit.

## Running tasks in containers

The daemon runs each task's runner in a container on the task's stack. A task's
`sandbox` decides where it runs. Absent or `container` is a container. `host` is
the bench itself, on macOS only, and fails with `host_not_supported` elsewhere.
Any other value fails with `unknown_sandbox`. Nothing falls back to the bench: a
container that can't be built, blocked, started or attached to fails the task.

So a bench needs a container runtime. With none, it claims no task, `host` tasks
included, since an offer doesn't say where its task runs. The owner sees why in
Dash, which the bench tells in `tasks.reason`, and in `bench-daemon status`.

Only a mission can run on the host. Chats and research tasks always run in a
container. A mission is marked for the host in the tracker, with `sandbox: host`
in the YAML of the "LLM Context" block of its objective (an initiative, epic or
ticket), of an epic it still works, or of an open ticket. One mark puts the whole
mission on the host. Dash then has you turn on "Run on Mac" as you start it, and
refuses a bench that is not a Mac. Such a mission runs as your own account and
can reach what you can.

The runtime has to be Docker's own engine (OrbStack, Docker Desktop or Docker
Engine). Another that speaks its API, such as Podman, counts as not ready. A
daemon run as root can't run a task in a container, since Claude Code refuses to
skip permissions as root, so it claims no task and says why in the same two
places.

The daemon downloads its sandbox image in the background and goes on polling.
Until it has it, it claims no task and says why in `tasks.reason` and
`tasks.sandbox`, and `bench-daemon status` gives the same reason, or says the
image is not downloaded yet when no daemon is fetching it. That holds back
`host` tasks too. The image is published a few minutes after a daemon release,
so a new daemon may wait for it, and takes tasks once it has it.

An image that goes later, as when it is pruned or the bench moves to another
engine, holds tasks back in the same way from the next poll on. The daemon looks
for it every 30 seconds and downloads it again. A download that fails is tried
again after 30 seconds, then after longer waits of up to 5 minutes, and there is
never more than one at a time.

### What the container runtime has to see

A container run mounts folders of the bench, so the runtime has to see them at
the same paths. On a Mac, an engine sees only what it shares with its virtual
machine, so it has to share every folder below, and it has to run as the bench's
user.

| Folder to share                      | By default                               | Sharing          |
| ------------------------------------ | ---------------------------------------- | ---------------- |
| `tasks` in the daemon's state        | `~/.local/state/bench-daemon/tasks`      | writable         |
| `runs` in the daemon's state         | `~/.local/state/bench-daemon/runs`       | writable         |
| `runner` in the daemon's state       | `~/.local/state/bench-daemon/runner`     | can be read-only |
| `run-tokens` in the daemon's state   | `~/.local/state/bench-daemon/run-tokens` | can be read-only |
| `mission-config` in the hooks' state | `~/.local/state/dash/mission-config`     | can be read-only |

The simplest way is to share the two state folders that hold them:
`~/.local/state/bench-daemon`, writable, and `~/.local/state/dash`, which can be
read-only. Each start of the daemon removes `run-tokens`, so share the folder
above it and not that one alone. `XDG_STATE_HOME` moves both state folders, and
`DASH_STATE_DIR` the hooks'. No container is given anything of the mailbox root,
so it needs no sharing.

Once it has the sandbox image, the daemon tests this: it makes a new folder in
each of those places, the same way a run makes its own, and starts one container
of that image with no network, as the bench's user, that reads what the daemon
wrote and writes it back where a run writes. No run's folder and no token is
mounted.

The test runs on the side, with up to a minute to finish, since the first
container of a virtual machine that has just started can be slow. Until the
first one has passed, the bench claims no task and says that it has not checked
yet. A bench that fails the test claims none either, and says that the container
runtime can't see its folders. A good result is reused for 10 minutes and a bad
one for 1 minute, so a fixed share is noticed without a restart, and an old
result stands while its replacement is tested. The folders are tested from
scratch for another engine or image, after the engine stops answering or loses
the image, and after a container is refused over a mount.

Only the running daemon tests. It records what it found in its state folder, and
`bench-daemon status` reports that, so it gives the reason Dash shows and leaves
nothing behind when it is stopped halfway. The daemon's own log has the error
behind a failed test, written when the kind of failure changes.

### Upgrading from a daemon that ran tasks on the host

- A bench with no container runtime takes no more tasks until it has one.
- The first task waits while the sandbox image downloads.
- A chat or mission that was open can't move into a container. One that was
  running at the restart is reported resumable, and its work stays in its
  folder. When it is next taken up, the bench saves its unsaved work on the
  branch `dash-task/<task id>` of your clone and removes the folder, and the chat
  fails with `host_chat_ended`. The message names that branch, and any branch the
  chat made commits on, or says there was nothing unsaved. The saving contacts
  neither GitHub nor Dash. When the work can't be saved, the folder is kept, the
  message says where it is, and the bench removes it only once the work is
  saved. To go on, start a new chat or mission.
- Dash offers a mission again by itself, unless you paused or stopped it. A chat
  is taken up when you next write to it, so an idle chat is told only then. If
  nobody writes to it, its work is saved when it is closed or expires, and there
  is no message.
- Of a chat whose folder an earlier version already removed, the bench doesn't
  know which branches it made. When it has no saved branch either, the message
  says that any commits it made are in your clone.
- A `git stash` made in a chat's or task's worktree on the host stays in your
  clone's stash list, and no message names it.
- A chat or research task with no repository has no branch. When a chat's folder
  holds anything, the folder is moved to `kept/` beside the task folders, and no
  clean-up removes it. The message says where, unless the chat is closed or
  expires first. A research task's files are moved there the same way only when
  the earlier daemon did not stop in the ordinary way, since stopping removed
  them.
- A mission marked to run on the host carries on there, on a Mac.
- A research task that was running at the restart fails with `daemon_restarted`.
  What becomes of its work depends on how the earlier daemon stopped:
  - Stopped in the ordinary way, it stopped the task and removed its worktree
    itself, without saving what was in it. Only commits on a branch or pushed are
    left, and the message names none.
  - Killed, or gone with a crash, it left the worktree. The new daemon saves the
    unsaved work on `dash-task/<task id>`, and the message names that branch and
    any other the task made commits on. When the work can't be saved, as when
    your clone has moved or its disk is not mounted, the folder is kept, the
    message says where, and the daemon tries again when it next starts.
  - Killed with the task's runner still going, the new daemon stops that runner
    first. If it can't, it leaves the folder and says so and where. It tries
    again when it next starts, and saves the work once the runner has ended.

### Why a task in a container fails

| Failure code                | What happened                                             |
| --------------------------- | --------------------------------------------------------- |
| `host_not_supported`        | It asked for the host, and the bench is not a Mac.        |
| `unknown_sandbox`           | Its `sandbox` is neither `container` nor `host`.          |
| `stack_file_invalid`        | The repository's `.dash/stack.yaml` can't be used.        |
| `sandbox_image_failed`      | Its image couldn't be pulled or built.                    |
| `sandbox_service_unhealthy` | A service of its stack didn't become healthy.             |
| `sandbox_network_failed`    | The network block couldn't be put up.                     |
| `host_chat_ended`           | A chat from before containers, which can't move into one. |
| `runner_error`              | Its container couldn't be made or started, or it failed.  |

### What a boxed run is given

The runner runs as the bench's user in the stack's image, in `/workspace`. An
image of a repository's own has to hold `node` 24, `claude` at
`/usr/local/bin/claude` and the plugins under `/opt/dash/plugins`, so it is best
built `FROM` the Dash sandbox image. These are all that is mounted:

| In the container       | What it is                                  | Access     |
| ---------------------- | ------------------------------------------- | ---------- |
| `/workspace`           | the task's own clone, or an empty folder    | read-write |
| `/run/dash/agentic`    | the run's own mailbox                       | read-write |
| `/run/dash/state`      | the run's own hooks state and Claude config | read-write |
| `/run/dash/token`      | the folder of the run's token files         | read-only  |
| `/run/dash/mission`    | a run's flight-rules settings               | read-only  |
| `/opt/dash/runner`     | the daemon's runner                         | read-only  |
| `/opt/dash/pnpm-store` | the repository's pnpm store volume          | read-write |

The Docker socket, your home folder, SSH keys, `gh` login, Claude config and
keychain are not, and neither is any other run's folder or token.

A Mac engine that runs containers in a virtual machine has to share the folders
these come from, which
[What the container runtime has to see](#what-the-container-runtime-has-to-see)
lists.

The tasks of one repository share a pnpm store, a volume named
`dash-pnpm-store-<repository>-<hash>-<bench>`, so tasks of the same repository
can change files that each other run. Tasks of other repositories never see it,
and neither does another daemon on the machine. A task with no repository shares
none: what it installs stays in its container. You can delete a store at any
time between runs, and the next run makes it again.

The runner's environment is the image's own and a fixed list: `HOME`,
`CLAUDE_CONFIG_DIR`, `AGENTIC_STATE_DIR`, `DASH_STATE_DIR`, `DASH_TASK_ID`,
`DASH_TASK_SANDBOX`, `DASH_CLAUDE_PATH`, the two pnpm store settings,
`FLIGHT_RULES_CONFIG` for a mission or a run with a Jira login,
`JIRA_OAUTH_TOKEN_FILE`, and the run's credentials and the `GH_*`, `GIT_*`,
`JIRA_*`, `FLIGHT_RULES_GITHUB_APP_*` and `OTEL_RESOURCE_ATTRIBUTES` variables
that go with them. Nothing of the daemon's environment is in it. Anyone who can
use the engine on the machine can read the environment, tokens included, with
`docker inspect`. The engine keeps no log of what the runner prints.

Every task run is told where it works in `DASH_TASK_SANDBOX`: `container` for a
run in a container, and `host` for a run on the bench itself. A value in the
daemon's own environment is never passed on.

Commits are by the `user.name` and `user.email` that git on the bench has in
your clone, or in the daemon's task folder for a task with no repository, and
for one that isn't set, by what git there makes of your settings, account and
machine. So where `author.name` or `author.email` also names someone, a commit on
the host is by them and one in a container is still by `user.name` and
`user.email`. When git there refuses to make up one that isn't set, as with
`user.useConfigOnly`, only the other is given, and a commit in the container is
refused for want of it. The runner sets
them in the container's global git config only where the image has none, so a
repository's or an agent's own author still wins. No git config file of yours is
mounted.

The plugins loaded are the image's: `dash-heartbeats` always, and `flight-rules`
for a personal run, a mission, a run with a Jira login and an agent that has it.
An agent's other plugins are not there. A restricted run loads only the image's
`dash-heartbeats` MCP server.

### The network block

Unless a task's `network` is `local`, the runner and every service are cut off
before anything of theirs runs. A container of the sandbox image holds each
one's network namespace, a short-lived one with `NET_ADMIN` puts an nftables
filter in it, and another checks it is there. The runner and services never have
`NET_ADMIN` or `NET_RAW`. If any step fails, the task fails with
`sandbox_network_failed`, or an added service is not started. The filter refuses:

- all IPv6 except loopback,
- the task network's gateway, its network and broadcast addresses, and the
  addresses of this machine's interfaces when the block is made,
- outside the task's own network, `0.0.0.0/8`, `10.0.0.0/8`, `100.64.0.0/10`,
  `169.254.0.0/16`, `172.16.0.0/12`, `192.0.0.0/24`, `192.168.0.0/16`,
  `198.18.0.0/15` and `224.0.0.0/3`,
- everything but port 53 on a DNS server the engine asks from inside the box.

So a box reaches the internet and its own services by name, but not servers on
this machine, other tasks or your local network. It was tested on OrbStack, and
CI tests it on Docker Engine; Docker Desktop is not tested. What it does not
cover:

- The build steps of a Dockerfile in a folder no agent has worked in, which is
  the repository's default branch, run on the engine's ordinary network.
- The engine pulls the images a stack file or Dockerfile names from their
  registries itself, so an image name an agent wrote can make it send a registry
  request to an address the box can't reach.
- A public address of your router that loops back into your network is an
  internet address to the filter.
- An address the machine gains after the block is made is not refused, unless a
  range above holds it.

### Ending and restarting

Cancel, the time limit, a lost lease, revoked credentials and a stopping daemon
stop the container as they stop a process. [Cleaning up](#cleaning-up) says what
each ending leaves.

A chat that an earlier version of the daemon started can't move into a
container, and ends as [Upgrading](#upgrading-from-a-daemon-that-ran-tasks-on-the-host)
says.

### Known limits

- With `network` set to `local`, a task reaches this machine's own servers,
  other containers and your local network, including a metrics collector
  listening on this machine.
- A task in a container can ask you a question whose links name another
  mission. If you answer it in Dash and keep the answer as a decision, it is
  filed under that mission.
- A task in a container can read `/proc/self/mountinfo`, which shows where on
  this machine its mounted folders are, your user name included.

## Task stacks

A task that runs in a container gets a stack: an image, a network of its own
and the services its repository declares in `.dash/stack.yaml`.

The image is the one the stack file names, or is built from its Dockerfile, or
with neither is the Dash sandbox image of the daemon's release,
`ghcr.io/good-ground-collective/dash-bench-sandbox:bench-daemon-v<version>`,
which is published a few minutes after the daemon. Naming that repository, with
any tag or none, always means the daemon's own. A development build has no
release, so it takes the image named by `BENCH_DAEMON_SANDBOX_IMAGE`, which may
exist only on this machine. A release build ignores the variable.

A built image is kept, and reused until the Dockerfile or the daemon's version
changes. The files a Dockerfile copies are not part of that. So a folder an
agent has already worked in, as a resumed chat's, may use a kept image but never
makes one that another task would use.

In such a folder, a task in a container that is cut off from this machine builds
nothing with the network. A resumed chat there, whose agent may have edited the
Dockerfile, gets the first of these:

1. An image already built from this Dockerfile.
2. The image its earlier run had, as the task's ledger entry names it, if the
   engine still holds it. The log says the Dockerfile was not built. This is
   also what it gets after an update of the daemon, so it can run in an image
   on the previous release's base.
3. A build with no network. `RUN` steps have none, and an `ADD` of anything but
   a plain path of the repository is refused. If the build fails, the task fails
   with `sandbox_image_failed`, and the message says why.

A task with `network: local` builds as any other. When the build of an image has run for 20
minutes, or its task is cancelled, the daemon has the engine cancel the build,
which ends the step it is running. A task whose build ran out of time fails.

The repository is treated as untrusted:

- Every image it names in its stack file or Dockerfile is pulled from its
  registry, even when the bench holds one of that name, so a repository cannot
  read an image that only your machine has. The exceptions are the daemon's own
  sandbox image and the images it built, which are not pulled again. The daemon
  sends no registry login.
- An image that a Dockerfile names may not have `ONBUILD` instructions that read
  from another image or stage.
- The build context is the clone without any `.git`, without what
  `.dockerignore` or `<Dockerfile>.dockerignore` leaves out, and without links
  whose own text points out of it. A link that leads out only through another
  link is still sent, as a link and never as the file behind it. The context is
  limited to 512 MiB and 200,000 files and folders. Files that .dockerignore
  leaves out can count towards the 200,000 when it has a ! rule.
- A stack file or Dockerfile that is a link, or lies in `.git`, is refused.
- A Dockerfile that one version of the engine could read as naming another image
  than the daemon does is refused, with a message that says what to change. An
  image's name must be written plainly, without escapes. Only a `FROM` can take
  it from a variable, which needs an `ARG` with a plain value before the first
  `FROM`, used as `$NAME`, `${NAME}` or with `:-`, `-`, `:+` or `+`. An `ARG`
  without a value counts as empty, so `${NAME:-word}` works with it, but `-` and
  `+` are refused. A variable that the engine sets itself, such as `TARGETARCH`,
  can't be part of the name. Flags can't hold quotes, escapes or spaces once they
  are read, a heredoc is opened as `<<NAME`, and `ONBUILD` can't be used with
  another escape character.
- A Dockerfile can't name a frontend other than `docker/dockerfile`, and is
  always built with the engine's own.
- A Dockerfile stage can't ask for a platform other than the engine's own.
  `$BUILDPLATFORM` and `$TARGETPLATFORM` work as the whole value of `--platform`.
- A repository can't name an image under `dash-sandbox/`, which is where the
  daemon keeps the images it builds.

Default services start on the task's network, each under its name, and the task
waits until each is healthy, for at most five minutes. A service with a health
check is asked through it. For any other, a second, short-lived container of the
sandbox image connects to its port, so it costs one more container and needs the
sandbox image even when the repository uses another.

Every container runs under an init process, may not gain privileges and drops
all capabilities; services keep the three that database images need to start.
Each container the daemon creates is also capped, and a stack file cannot change
the caps. Set them in the daemon's config file:

| Field                | Default | What it caps, for each container |
| -------------------- | ------- | -------------------------------- |
| `sandboxCpus`        | 4       | processors, at most the engine's |
| `sandboxMemoryBytes` | 8 GiB   | memory, in bytes                 |
| `sandboxPids`        | 4096    | processes                        |

A cap of the wrong type, such as a string, stops the daemon from reading its
settings, just as a wrongly typed `autoUpdate` does. `bench-daemon pair` keeps
the caps.

The steps of a Dockerfile build have no memory, CPU or PID cap, because the
engine's build call ignores them (tested on Docker 29.4). A build can therefore
exhaust the container VM's memory on a Mac, or the host's on Linux. A build
the daemon can't cancel, because the daemon was killed or the engine doesn't
answer, can go on running in the engine. A build the daemon watches is cancelled
at its time limit, which is why this is accepted, though one left running by a
killed daemon has no limit. Capping builds is tracked in
[issue 1554](https://github.com/Good-Ground-Collective/dash/issues/1554).

Every container, network and built image of a stack is labelled with the task
and written in the task's ledger entry before it is made. A volume that a
service's image declares, as a database's does, is neither, and goes with its
container. The daemon removes the containers, their volumes and the network
however the task ends, and keeps the images it built. If the daemon is killed,
or the engine doesn't answer, containers and networks can be left behind, which
the daemon removes as [Cleaning up](#cleaning-up) says.

### Services added during a run

A run's agent can ask for one more service with the `add_service` tool. The
request is a file in the `services/` folder of its session's mailbox, which is
never forwarded to Mission Control, and the daemon writes its reply beside it.
A run on the bench itself has every request refused.

A task can add the services of its stack file, `default` and `optional` as they
were when the stack was built, and those of Dash's catalog. The stack file's
service counts over a catalog one of the same name. The added service runs like
a default one: on the task's network under its name, capped, labelled and
recorded in the ledger. The reply comes once it is healthy, with the name as its
host. It is removed with the task, and also when a chat pauses, so a resumed
chat asks again.

| Service    | Image                | Port | Login                            |
| ---------- | -------------------- | ---- | -------------------------------- |
| `postgres` | `postgres:18-alpine` | 5432 | user `postgres`, password `dash` |
| `redis`    | `redis:8-alpine`     | 6379 | none                             |

The password is not a secret, since only the task's own network reaches the
service. Each catalog image is pinned in `internal/sandbox/catalog.go` by the
digest of its multi-platform index. To update one, run
`docker buildx imagetools inspect postgres:18-alpine` (or `redis:8-alpine`), put
the `Digest` at the top of the output in that file, and run the tests against a
real engine.

A refusal says why:

- `not-boxed`: the run has no container of its own, as it runs on the host.
- `unknown-service`: neither the stack file nor the catalog names it.
- `already-running`: it runs. The reply says at which host and port. A service
  whose container has stopped is started again instead.
- `start-failed`: its image could not be pulled, it did not become healthy, or
  the bench could not start it. What it created is removed.
- `invalid-request`: the daemon could not read the request.
- `too-many`: a limit below was reached.

Whatever writes the `services/` folders is not trusted, and the daemon can reach
the engine, so what one run can make it do is bounded:

| Limit                                      | Value  | Why                                        |
| ------------------------------------------ | ------ | ------------------------------------------ |
| Added services running or starting at once | 5      | each may use the whole cap of a container  |
| Starts tried in a run                      | 20     | each pulls an image and creates containers |
| Requests waiting on a start in progress    | 100    | they are held in the daemon's memory       |
| Requests taken in one look, each second    | 20     | the rest wait for the next look            |
| Session folders looked at in one look      | 64     | the next look goes on after them           |
| Size of a request file                     | 16 KiB | a request is a few hundred bytes           |

No link is followed to a `services/` folder, only a regular file is opened, and
a reply holds nothing of the request, the engine or the bench beyond the name,
host and port of a known service. The reason an agent gives is never logged.
Requests and replies left by an earlier run of a task are discarded before its
runner starts.

## Cleaning up

### What each ending leaves

Done, failed, cancelled, the time limit, the silence limit, a lost lease and a
stopping daemon all remove the runner's container, the services, the network,
the anonymous volumes of those containers, the run's token folder, its state
folders and its flight-rules settings. The task's folder, a clone or a worktree, is
removed too.

A chat is different while it can still be resumed. It keeps its folder, its
session and its state folders, and no container or network. It keeps them when
it pauses, when the daemon stops and when its lease lapses. Closing it in Dash,
or leaving it for seven days, removes the folder after its work is saved.

A folder whose work can't be saved stays, and the daemon tries again. The
daemon never removes such a folder to free space. It never touches `kept` under
its tasks folder.

### After a crash

A daemon that starts removes the containers and networks an earlier run left,
before it asks Dash anything, and then the folders, run folders and mission
settings. This works while Dash can't be reached. The folders wait, though, if
there is no kept config to start from.

The daemon marks what it creates with a random value of its own, kept in the
`bench-id` file in its state folder. It removes only what carries that value, so
two daemons on one machine leave each other's alone. It also removes the
containers and networks of the tasks its ledger names, which covers ones made
before there was a value. If the engine doesn't answer, the daemon gives up
after 30 seconds, goes on polling and tries again every minute. The folders of
those tasks stay until their containers are gone.

Then the daemon saves and removes the folders of boxed chats left for seven
days. That needs the engine too, so polling waits at most 30 seconds more for
it, and not at all if the engine didn't answer before. A chat that couldn't be
cleared keeps its folder and session, can be resumed, and is tried again every
hour.

If `bench-id` can't be read, the daemon marks nothing, removes nothing that
carries a value, and prunes only the build cache. It tries to read it again every
minute. Delete a damaged file, and the daemon makes a new one. A running daemon
keeps the value it has read until it restarts.

A task may have a container or network that carries a value the daemon can't
match, for example after `bench-id` was made again. The daemon then leaves it,
and keeps the task's folder, state and record, because the container may still
write to them. The task can't run again on this bench until it is gone. The log
names what was left and gives the command that removes it, such as
`docker rm -f -v <name>` and `docker network rm <name>`. Run it only if it is
this bench's and not another daemon's. The daemon then finishes the clean-up,
within a minute after a start and otherwise at the latest at its next start.
What carries the old value and belongs to no such task stays.

### Pruning

**Pruning can make the next build of your other projects slower**, because it
trims Docker's build cache, which they share. To raise the limit, raise
`sandboxImageCapBytes`.

Once an hour, beside its other work, the daemon prunes what it keeps on disk.
Two fields of its config file set the limits:

| Field                  | Default | What it limits                         |
| ---------------------- | ------- | -------------------------------------- |
| `sandboxImageCapBytes` | 20 GB   | Dash's images and Docker's build cache |
| `sandboxStoreCapBytes` | 10 GB   | the pnpm stores, all together          |

Both are numbers of bytes: 40 GB is `40000000000`. Edit the file and the next
prune reads it. `bench-daemon pair` keeps both.

#### The build cache

Docker has one build cache for the whole machine and can't say whose a part of
it is.

The one limit is split in half: with the default, 10 GB for the cache and 10 GB
for Dash's images. When the cache is over its half, the daemon has Docker trim
it to that size, oldest first. It leaves what was used in the last hour, and
never asks for the whole cache. Under its half, the cache is not touched.

What the cache shares with images is not counted here. The part shared with
Dash's images counts in their half, and moves to the cache's half if the image
is removed and the cache keeps it. What the cache shares only with images the
daemon doesn't count, such as your own, counts in neither.

#### Images and stores

The daemon removes, least recently used first, images it built under
`dash-sandbox/` and older releases of the sandbox image that it pulled. It stops
when Dash's images are within their half. It keeps:

- the sandbox image of its own release
- an image a container uses
- the image a chat that can be resumed last ran in
- an image you also tagged as something else
- an image whose removal would free nothing, because images that stay hold all of
  its layers

An old release and the images built on it share layers, so the release goes only
once those images are gone.

How the images are counted:

- Each layer counts once, however many of Dash's images hold it. The images that
  stay count too, so they can take up the half, or more than it, by themselves.
- A layer that one of your own images also holds counts as well, though removing
  Dash's image doesn't free it.
- Some engines also keep each layer packed, and don't say how large that copy
  is. The daemon then estimates how much of it images share.
- When it can't tell exactly how much images share, it counts more rather than
  less.
- When the engine doesn't give the sizes of the layers, or takes over two
  minutes to, the daemon removes no more images in that prune and the log says
  so.
- Images that lost their tags, and those of another daemon, don't count.

Stores are removed the same way, and one a container uses stays.

### What stays on the machine

The daemon never removes these. Remove them yourself if you want the room back.

- Images that stack files and services name, such as `postgres`.
- Images, stores and pulled sandbox images from a daemon older than this
  clean-up. `docker image ls` and `docker volume ls` show them.
- A container or network from such a daemon that no ledger names.
- The `dash-task/<task id>` branches that hold saved work, in your clones.
- Anything that carries another daemon's value, or no Dash label.

A daemon older than another one on the same machine may need to pull its sandbox
image again after the newer one prunes it. A bench installed with `--no-tasks`
cleans nothing up.

## Updating harnesses

Dash can ask the daemon to update an agent harness, such as Claude Code, from
the bench's page under Settings. This is the one thing Dash can make run on a
bench, so it is held to a narrow rule: Dash sends a harness id and nothing else,
and the daemon decides what updating that harness runs from a table compiled
into the binary (`internal/harnessupdate`). A request is never given a command
line, arguments, a path or an environment.

- **A separate permission.** Only a bench paired with harness updates approved
  holds the `bench:harness-update` scope, which a person grants by approving the
  pairing and can't add to a service account. Without it Dash refuses to record
  an update for the bench and answers its daemon's `GET
/api/benches/<bench-id>/commands` with 403, so the daemon asks again only every
  ten minutes, and Dash shows no Update button.
- **The allowlist.** An id the table doesn't list is refused and nothing runs.
  So is a request whose payload carries a `command`, `commandLine` or `args`
  key, which a `bench.command` never does.
- **What runs.** The command depends on how the harness was installed, which the
  daemon reads from where the harness's program really is after following
  symlinks: under `node_modules` it is the harness's npm package
  (`npm install --global <package>@latest`), under a Homebrew `Cellar` or
  `Caskroom` it is `brew upgrade <name>`, and otherwise it is the harness's own
  updater where it has one (`claude update`, `opencode upgrade`). A harness
  installed in a way the table has no command for is refused. Commands run
  directly, never through a shell, with no input and a limit of 15 minutes.
- **Waiting for agents.** The daemon follows the heartbeats it forwards. It
  waits until no agent session using that harness is working or waiting on
  something outside itself, checking every few seconds, and after 30 minutes
  reports the update as `deferred` without running anything.
- **One at a time, and the answer.** Updates run one after another. Each ends in
  a `bench.command-result` with the outcome (`updated`, `failed` or `deferred`),
  the exit status when a command ran, the end of its output with secrets masked,
  and the harness's version read again afterwards. A result Dash doesn't take is
  kept and sent before anything else runs.
- **Where the latest version comes from.** Mission Control looks it up from npm
  or GitHub releases and keeps it for an hour. The daemon does not look it up.
- **Two more actions.** The table also holds two compiled actions that Dash asks
  for by id, in the same `harnessId` field, under the same permission and with
  the same refusals. Neither waits for agents.
  - `bench-daemon` runs the signed self-update now, with the same verification
    as the hourly check and even when `autoUpdate` is false. It reports
    `updated` with the version, then exits so the service manager starts the new
    binary; a daemon already current reports `updated` at its version without
    exiting. Run outside a service (not started with
    `BENCH_DAEMON_SERVICE=1`, or a development build) it fails with that reason
    and changes nothing, since exiting would stop it for good. If Dash is
    unreachable the daemon keeps the result and restarts once Dash has taken it.
  - `claude-plugins` runs `claude plugin marketplace update flight-rules`,
    `claude plugin marketplace update dash`,
    `claude plugin update flight-rules@flight-rules` and
    `claude plugin update dash-heartbeats@dash`, each directly, then points
    `~/.local/bin/flight-rules` at the newest installed
    `bin/flight-rules.mjs` from `claude plugin list --json`, by making a
    temporary link and renaming it over the old one. A failing step ends the
    update and the result names it with the end of its output. Sessions already
    running keep their old plugin copy until they reload or restart.

## Layout

- `cmd/bench-daemon` is the entry point and wires the pieces together.
- `internal/command` holds what each subcommand does.
- `internal/pairing` is the device-code flow against Dash.
- `internal/dash` is how a paired bench calls Dash with its key.
- `internal/sampling` decides what is reported when, `internal/machine` reads
  the computer, `internal/harness` finds the harnesses, and `internal/backlog`
  keeps the samples Dash has not taken.
- `internal/heartbeats` forwards the hooks' outbox to Dash,
  `internal/mailbox` forwards the agents' mailbox outboxes,
  `internal/missions` reports mission status,
  `internal/runstate` keeps each task run's own state folders, `internal/files`
  reads and writes folders that are not trusted, and
  `internal/relaylock` and `internal/filelease` are the claims it shares with
  the hooks.
- `internal/keychain`, `internal/systemdcreds` and `internal/settings` hold
  the key and the config, and `internal/keystore` picks between the first two.
- `internal/service` writes the launchd agent, launchd daemon or systemd
  service and drives the service manager.
- `internal/selfupdate` finds, verifies and installs newer releases.
- `internal/docker` talks to the container engine, and `internal/sandbox` builds
  the stack a task runs in.
- `internal/harnessupdate` holds the allowlist of harness updates and runs them,
  and `internal/activity` follows which agents are working so an update can wait.
- `internal/dashtest` is a fake Dash for tests, `internal/servicetest` is a
  fake service manager, `internal/systemdcredstest` is a fake systemd-creds and `internal/releasetest` is a fake release server.
- `install.sh` and `bin/build-release` make up a release; `package.json` holds
  its release configuration.

Clients built with both release-verification keys keep a version floor beside the
installed executable. An update reserves the verified version and binary digest
before replacing the executable. If replacement is interrupted, run
`bench-daemon update` again with the same published artifact to complete it;
a different binary at the reserved version and older releases are refused. The
floor and its lock must remain beside the executable across service and manual
invocations. The floor and lock must be owned by the updating user and cannot
be group- or world-writable. Keep the installation directory writable only by
trusted administrators. The lock retains an enrollment marker, so a missing
floor is refused after enrollment. If both the floor and lock are removed or
restored together with an older executable, local state cannot distinguish that
from a new installation. The update-check status file is diagnostic and is not
the floor.

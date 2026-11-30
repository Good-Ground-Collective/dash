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
  its key, and whether the service is installed and where its logs are. It
  exits non-zero when the bench is not paired or Dash does not accept the key.
- `bench-daemon run` loads the pairing, checks it by fetching the bench's
  config, and keeps running until it receives SIGINT or SIGTERM. While it
  runs it forwards the agents' heartbeats to Dash (see below). Sampling and
  metrics are added to it later.
- `bench-daemon install` makes the daemon a service of the operating system,
  so the bench reports from boot or login without a terminal open, and then
  starts it. It refuses until the bench is paired. Installing again replaces
  the service. `--dry-run` prints the file it would write and the commands it
  would run, and changes nothing.
- `bench-daemon uninstall` stops the service and removes what `install` wrote,
  including the logs. It leaves the pairing alone. It also takes `--dry-run`.
- `bench-daemon unpair` removes the key and the config from this machine. It
  does not revoke the key in Dash.

## Where things live

The key is in the macOS Keychain or the Linux Secret Service under the service
name `dash-bench-daemon`, and nowhere else: not on screen, not in a file. The
config file, `bench-daemon/config.json` in the user's config directory, holds
only Dash's address and the bench id.

A Linux machine with no Secret Service, such as a headless server, is refused
at `pair`, before the code is shown, so a key is never issued that has nowhere
to go. Keeping the key on such machines is tracked in
[#329](https://github.com/Good-Ground-Collective/dash/issues/329).

## Running as a service

The service is a per-user service, not a system one, so the daemon can read
the user's keychain and the hooks outbox in the home directory.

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

`bench-daemon status` says where the logs are.

## Forwarding heartbeats

The dash hooks write each agent heartbeat to a local outbox, and on a bench
the daemon sends them. It reads the outbox in the hooks' state directory
(`$DASH_STATE_DIR`, else `$XDG_STATE_HOME/dash`, else `~/.local/state/dash`,
the same lookup the hooks use) and posts the heartbeats to Dash in order,
a batch at a time, with the bench key from the keychain. See
`packages/hooks/README.md` for the files. A service does not see variables set
in a shell, so a bench whose hooks use a non-default state directory has to
give the service the same variable.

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
  lock the hooks' relay takes, so hooks start no relay and the two never send
  at once. If a relay is running when the daemon starts, the daemon waits for
  it to finish and then takes over. When the daemon stops it releases
  `relay.pid`, and the hooks' relay works as before.
- **Reporting name.** Heartbeats are reported under the `reporterName` in the
  hooks' `hooks.json`, so a session keeps one name whichever of the two sends
  it, and under the bench id when that file names none. Only the name is read
  from the file; the daemon never uses its key. Until agents are registered to
  benches, a bench key may report under any name.

## Installing from a release

Each release of the daemon is a GitHub release tagged `bench-daemon-v<version>`
with binaries for macOS and Linux on amd64 and arm64, a `checksums.txt`, and
`install.sh`. The root `v*` releases belong to the web apps, so the script looks
for the newest `bench-daemon-v*` release itself:

```sh
curl -fsSL https://raw.githubusercontent.com/Good-Ground-Collective/dash/main/apps/bench-daemon/install.sh | sh
```

It checks the download against `checksums.txt` and puts `bench-daemon` in
`~/.local/bin`. Set `BENCH_DAEMON_INSTALL_DIR` to put it elsewhere and
`BENCH_DAEMON_VERSION` to a tag such as `bench-daemon-v0.1.0` to pick a
release. Then pair the bench and install the service:

```sh
bench-daemon pair --api-url <url>
bench-daemon install
```

The service runs the binary at the path it was installed from, so run
`bench-daemon install` again after moving or upgrading it.

## Layout

- `cmd/bench-daemon` is the entry point and wires the pieces together.
- `internal/command` holds what each subcommand does.
- `internal/pairing` is the device-code flow against Dash.
- `internal/dash` is how a paired bench calls Dash with its key.
- `internal/heartbeats` forwards the hooks' outbox to Dash, and
  `internal/relaylock` and `internal/filelease` are the claims it shares with
  the hooks.
- `internal/keychain` and `internal/settings` hold the key and the config.
- `internal/service` writes the launchd or systemd service and drives the
  service manager.
- `internal/dashtest` is a fake Dash for tests, and `internal/servicetest` is
  a fake service manager.
- `install.sh` and `bin/build-release` make up a release; `package.json` holds
  its release configuration.

# bench-daemon

The program that runs on a bench, a Mac or Linux desktop where agents work, and
speaks for it to Dash. It is a Go module that reads and writes the messages in
`packages/standards/go`.

## Commands

- `bench-daemon pair --api-url <url>` shows a code and a link. You approve the
  code in Dash with a passkey, and the daemon receives a key scoped to that
  bench. Pairing a bench that is already paired replaces its key. Without
  `--api-url` it reuses the address from the earlier pairing.
- `bench-daemon status` says whether the bench is paired and whether Dash
  accepts its key. It exits non-zero when either is not so.
- `bench-daemon run` loads the pairing and checks it by fetching the bench's
  config. Sampling and reporting are added to it later.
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

## Layout

- `cmd/bench-daemon` is the entry point and wires the pieces together.
- `internal/command` holds what each subcommand does.
- `internal/pairing` is the device-code flow against Dash.
- `internal/dash` is how a paired bench calls Dash with its key.
- `internal/keychain` and `internal/settings` hold the key and the config.
- `internal/dashtest` is a fake Dash for tests.

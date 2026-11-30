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

The plugin carries no code of its own. `package.json` pins a `dash-hooks` range (`^1.3.0`), and `scripts/dash-hooks.sh` installs it into the plugin's data directory (`${CLAUDE_PLUGIN_DATA}`) and runs it for every hook in `hooks/hooks.json`. `install.log` in the data directory records the latest install or refresh. Until the package is installed, or if an install fails, every hook does nothing and the session carries on.

Every install and refresh is staged, then swapped in whole, so a hook never runs from a half-written install:

- **Layout:** each install lives in its own directory under `installs/`, and a `current` symlink in the data directory points at the one in use. Every hook resolves `current` to the real install directory before it starts `dash-hooks`.
- **Staging:** a new install is built in `installs/.staging-*`, checked (the `dash-hooks` binary is there and its version is inside the pinned range), renamed into `installs/`, and only then does `current` flip to it, in a single atomic rename. Hooks from other sessions keep running from the previous install until the flip.
- **Interrupted or failed runs:** a refresh that fails, runs offline, or is killed at any point never touches `current`, so the previous install stays in use. Its leftover staging directory is removed by the next install or refresh.
- **Running relays:** the relay and metrics tee that `dash-hooks` starts keep running from the install directory they were started in, because they were started from its real path. A replaced install is therefore kept for 24 hours (`DASH_HOOKS_RETIRE_MINUTES`), which is long enough for an idle relay to exit, and removed by the next install or refresh after that.
- **Older flat installs:** installs from before staging keep `node_modules` and `package.json` directly in the data directory. They keep serving hooks until the first staged install replaces them, which starts in the background at the next session start, and are removed on the same 24-hour schedule.

On each `SessionStart` the launcher keeps that install current:

- **Out of range:** if the plugin's `package.json` changed, or the installed `dash-hooks` is missing or falls outside the pinned range (1.1.0 installed against `^1.3.0`, say), it stages a new install and the session waits a few seconds for it.
- **Daily refresh:** otherwise, at most once every 24 hours (`refresh.stamp` in the data directory records the last attempt), it stages the newest release in the pinned range in the background, so session start never waits.

So new 1.x releases reach existing installs on their own, with no plugin update. A 2.x release is outside the range and needs the pin raised in `package.json`, with `version` in `.claude-plugin/plugin.json` set to match so Claude Code picks the change up. A test in `packages/hooks` keeps the two in step.

## Updating from 1.1.0

Installs from before the launcher refreshed itself stay on `dash-hooks` 1.1.0 until the plugin itself is updated. In Claude Code, run:

```
/plugin marketplace update dash
/plugin update dash-heartbeats@dash
```

Then restart Claude Code. The next session reinstalls the current `dash-hooks`; after that, new 1.x releases arrive on their own.

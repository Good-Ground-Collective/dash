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

On each `SessionStart` the launcher keeps that install current:

- **Out of range:** if the plugin's `package.json` changed, or the installed `dash-hooks` is missing or falls outside the pinned range (1.1.0 installed against `^1.3.0`, say), it reinstalls and the session waits a few seconds for it.
- **Daily refresh:** otherwise, at most once every 24 hours (`refresh.stamp` in the data directory records the last attempt), it updates to the newest release in the pinned range in the background, so session start never waits. A refresh that fails or runs offline leaves the working install as it was.

So new 1.x releases reach existing installs on their own, with no plugin update. A 2.x release is outside the range and needs the pin raised in `package.json`, with `version` in `.claude-plugin/plugin.json` set to match so Claude Code picks the change up. A test in `packages/hooks` keeps the two in step.

## Updating from 1.1.0

Installs from before the launcher refreshed itself stay on `dash-hooks` 1.1.0 until the plugin itself is updated. In Claude Code, run:

```
/plugin marketplace update dash
/plugin update dash-heartbeats@dash
```

Then restart Claude Code. The next session reinstalls the current `dash-hooks`; after that, new 1.x releases arrive on their own.

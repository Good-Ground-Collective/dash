#!/bin/sh
root=${CLAUDE_PLUGIN_ROOT:-}
data=${CLAUDE_PLUGIN_DATA:-}
if [ -z "$root" ] || [ -z "$data" ]; then
  exit 0
fi

refresh_minutes=${DASH_HOOKS_REFRESH_MINUTES:-1440}
stamp="$data/refresh.stamp"

run_npm() {
  npm "$1" --prefix "$data" --omit=dev --ignore-scripts --no-audit --no-fund --loglevel=error
}

take_lock() {
  mkdir -p "$data" || return 1
  find "$data" -maxdepth 1 -name install.lock -mmin +10 -exec rmdir {} \; 2>/dev/null
  mkdir "$data/install.lock" 2>/dev/null
}

installed_satisfies_pin() {
  node -e '
    const fs = require("fs");
    const [root, data] = process.argv.slice(1);
    const name = "@good-ground-collective/dash-hooks";
    const range = JSON.parse(fs.readFileSync(root + "/package.json", "utf8")).dependencies[name];
    const caret = /^\^(\d+)\.(\d+)\.(\d+)$/.exec(range);
    if (!caret) process.exit(0);
    const installed = JSON.parse(fs.readFileSync(data + "/node_modules/" + name + "/package.json", "utf8")).version;
    const found = /^(\d+)\.(\d+)\.(\d+)/.exec(installed);
    if (!found) process.exit(1);
    const [want, have] = [caret, found].map((m) => m.slice(1).map(Number));
    const sameMajor = have[0] === want[0];
    const atLeast = have[1] > want[1] || (have[1] === want[1] && have[2] >= want[2]);
    process.exit(sameMajor && atLeast ? 0 : 1);
  ' "$root" "$data" 2>/dev/null
}

install_pinned() {
  take_lock || return 0
  if cp "$root/package.json" "$root/.npmrc" "$data/" &&
    run_npm install >"$data/install.log" 2>&1; then
    touch "$stamp"
  else
    rm -f "$data/package.json"
  fi
  rmdir "$data/install.lock"
}

refresh_in_background() {
  take_lock || return 0
  touch "$stamp"
  (
    run_npm update >"$data/install.log" 2>&1
    rmdir "$data/install.lock"
  ) </dev/null >/dev/null 2>&1 &
}

refresh_is_due() {
  [ -z "$(find "$stamp" -mmin "-$refresh_minutes" 2>/dev/null)" ]
}

start_session() {
  if ! cmp -s "$root/package.json" "$data/package.json" || ! installed_satisfies_pin; then
    install_pinned
  elif refresh_is_due; then
    refresh_in_background
  fi
}

if [ "${1:-}" = session-start ]; then
  start_session
fi

bin="$data/node_modules/.bin/dash-hooks"
if [ -x "$bin" ]; then
  "$bin" "$@"
fi
exit 0

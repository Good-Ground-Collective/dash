#!/bin/sh
root=${CLAUDE_PLUGIN_ROOT:-}
data=${CLAUDE_PLUGIN_DATA:-}
if [ -z "$root" ] || [ -z "$data" ]; then
  exit 0
fi
mkdir -p "$data" && data=$(cd "$data" && pwd -P) || exit 0

# shellcheck source-path=SCRIPTDIR source=active-install.sh
. "$(dirname "$0")/active-install.sh"

refresh_minutes=${DASH_HOOKS_REFRESH_MINUTES:-1440}
retire_minutes=${DASH_HOOKS_RETIRE_MINUTES:-1440}
pin_retry_minutes=${DASH_HOOKS_PIN_RETRY_MINUTES:-5}
pin_attempt="$data/pin-install.attempt"
stamp="$data/refresh.stamp"
installs="$data/installs"
current="$data/current"

run_npm() {
  npm install --prefix "$1" --omit=dev --ignore-scripts --no-audit --no-fund --loglevel=error
}

take_lock() {
  find "$data" -maxdepth 1 -name install.lock -mmin +10 -exec rmdir {} \; 2>/dev/null
  mkdir "$data/install.lock" 2>/dev/null
}

satisfies_pin() {
  node -e '
    const fs = require("fs");
    const [root, dir] = process.argv.slice(1);
    const name = "@good-ground-collective/dash-hooks";
    const range = JSON.parse(fs.readFileSync(root + "/package.json", "utf8")).dependencies[name];
    const caret = /^\^(\d+)\.(\d+)\.(\d+)$/.exec(range);
    if (!caret) process.exit(0);
    const installed = JSON.parse(fs.readFileSync(dir + "/node_modules/" + name + "/package.json", "utf8")).version;
    const found = /^(\d+)\.(\d+)\.(\d+)/.exec(installed);
    if (!found) process.exit(1);
    const [want, have] = [caret, found].map((m) => m.slice(1).map(Number));
    const sameMajor = have[0] === want[0];
    const atLeast = have[1] > want[1] || (have[1] === want[1] && have[2] >= want[2]);
    process.exit(sameMajor && atLeast ? 0 : 1);
  ' "$root" "$1" 2>/dev/null
}

is_recent() {
  [ "$2" -gt 0 ] && [ -n "$(find "$1" -maxdepth 0 -mmin "-$2" 2>/dev/null)" ]
}

complete_install() {
  [ -x "$1/node_modules/.bin/dash-hooks" ] && satisfies_pin "$1"
}

point_current_at() {
  node -e '
    const fs = require("fs");
    const [target, link] = process.argv.slice(1);
    const pending = link + ".pending-" + process.pid;
    try {
      fs.symlinkSync(target, pending);
      fs.renameSync(pending, link);
    } catch (error) {
      fs.rmSync(pending, { force: true });
      process.exit(1);
    }
  ' "$1" "$current" 2>/dev/null
}

remove_abandoned_and_retired_installs() {
  live=$(active_install "$current" "$data")
  rm -rf "$installs"/.staging-*
  for dir in "$installs"/*; do
    [ -d "$dir" ] || continue
    [ "$dir" = "$live" ] && continue
    is_recent "$dir" "$retire_minutes" && continue
    rm -rf "$dir"
  done
  if [ -d "$current/node_modules" ] && [ -d "$data/node_modules" ] && ! is_recent "$data/node_modules" "$retire_minutes"; then
    rm -rf "$data/node_modules" "$data/package.json" "$data/package-lock.json" "$data/.npmrc"
  fi
}

mark_retired() {
  if [ "$1" = "$data" ]; then
    touch "$data/node_modules"
  elif [ -n "$1" ]; then
    touch "$1"
  fi
}

stage_and_swap() {
  previous=$(active_install "$current" "$data")
  id="$(date +%s)-$$"
  stage="$installs/.staging-$id"
  remove_abandoned_and_retired_installs
  if mkdir -p "$stage" &&
    cp "$root/package.json" "$root/.npmrc" "$stage/" &&
    run_npm "$stage" >"$data/install.log" 2>&1 &&
    complete_install "$stage" &&
    mv "$stage" "$installs/$id" &&
    point_current_at "installs/$id"; then
    touch "$stamp"
    mark_retired "$previous"
    remove_abandoned_and_retired_installs
    return 0
  fi
  rm -rf "${stage:?}" "${installs:?}/${id:?}"
  return 1
}

install_pinned() {
  take_lock || return 0
  stage_and_swap
  rmdir "$data/install.lock"
}

run_held_install_in_background() {
  (
    stage_and_swap
    rmdir "$data/install.lock"
  ) </dev/null >/dev/null 2>&1 &
}

install_in_background() {
  take_lock || return 0
  [ "${1:-}" = stamp ] && touch "$stamp"
  run_held_install_in_background
}

refresh_in_background() {
  install_in_background stamp
}

hooks_log_path() {
  case "${DASH_STATE_DIR:-}" in
    /*) printf '%s/hooks.log\n' "$DASH_STATE_DIR"; return ;;
  esac
  case "${XDG_STATE_HOME:-}" in
    /*) printf '%s/dash/hooks.log\n' "$XDG_STATE_HOME" ;;
    *) printf '%s/.local/state/dash/hooks.log\n' "${HOME:-}" ;;
  esac
}

installed_version() {
  node -e '
    const fs = require("fs");
    const name = "@good-ground-collective/dash-hooks";
    const manifest = process.argv[1] + "/node_modules/" + name + "/package.json";
    process.stdout.write(JSON.parse(fs.readFileSync(manifest, "utf8")).version);
  ' "$1" 2>/dev/null
}

plugin_pin() {
  node -e '
    const fs = require("fs");
    const name = "@good-ground-collective/dash-hooks";
    process.stdout.write(JSON.parse(fs.readFileSync(process.argv[1] + "/package.json", "utf8")).dependencies[name]);
  ' "$root" 2>/dev/null
}

warn_below_pin() {
  version=$(installed_version "$1")
  [ -n "$version" ] || return 0
  log=$(hooks_log_path)
  mkdir -p "$(dirname "$log")" 2>/dev/null || return 0
  printf '%s %s pid=%s dash-hooks %s is below the plugin pin %s\n' \
    "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "${event:--}" "$$" "$version" "$(plugin_pin)" >>"$log" 2>/dev/null
}

refresh_is_due() {
  [ -z "$(find "$stamp" -mmin "-$refresh_minutes" 2>/dev/null)" ]
}

start_session() {
  active=$(active_install "$current" "$data")
  if [ -z "$active" ] || ! cmp -s "$root/package.json" "$active/package.json" || ! satisfies_pin "$active"; then
    install_pinned
  elif [ "$active" = "$data" ] || refresh_is_due; then
    refresh_in_background
  fi
}

pin_is_met_by_staged_install() {
  [ -n "$1" ] && [ "$1" != "$data" ] && cmp -s "$root/package.json" "$1/package.json" && satisfies_pin "$1"
}

check_pin_in_background() {
  active=$(active_install "$current" "$data")
  pin_is_met_by_staged_install "$active" && return 0
  take_lock || return 0
  if is_recent "$pin_attempt" "$pin_retry_minutes"; then
    rmdir "$data/install.lock"
    return 0
  fi
  touch "$pin_attempt"
  [ -n "$active" ] && ! satisfies_pin "$active" && warn_below_pin "$active"
  run_held_install_in_background
}

event=${1:-}
if [ "$event" = session-start ]; then
  start_session
else
  check_pin_in_background
fi

active=$(active_install "$current" "$data")
if [ -n "$active" ] && [ -x "$active/node_modules/.bin/dash-hooks" ]; then
  exec "$active/node_modules/.bin/dash-hooks" "$@"
fi
exit 0

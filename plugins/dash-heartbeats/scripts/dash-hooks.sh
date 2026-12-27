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
lock_wait_seconds=${DASH_HOOKS_LOCK_WAIT_SECONDS:-120}
case "$lock_wait_seconds" in
  '' | *[!0-9]*) lock_wait_seconds=120 ;;
esac
pin_attempt="$data/pin-install.attempt"
stamp="$data/refresh.stamp"
installs="$data/installs"
current="$data/current"

# shellcheck source-path=SCRIPTDIR source=plugin-install.sh
. "$(dirname "$0")/plugin-install.sh"

install_is_needed() {
  active=$(active_install "$current" "$data" "$root")
  [ -z "$active" ] || ! cmp -s "$root/package.json" "$active/package.json" || ! satisfies_pin "$root" "$active"
}

install_pinned() {
  deadline=$(($(date +%s) + lock_wait_seconds))
  waited=0
  until take_lock; do
    [ "$(date +%s)" -lt "$deadline" ] || return 0
    waited=1
    sleep 0.2
  done

  if install_is_needed; then
    if [ "$waited" = 1 ]; then
      run_held_install_in_background
      return 0
    fi
    stage_and_swap
  fi
  release_lock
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

# shipped_install_is_in_use: an install shipped inside the plugin's folder is updated with the plugin, so the hooks never install or refresh over it.
shipped_install_is_in_use() {
  [ "$(active_install "$current" "$data" "$root")" = "$root" ]
}

start_session() {
  shipped_install_is_in_use && return 0
  if install_is_needed; then
    install_pinned
  elif [ "$active" = "$data" ] || refresh_is_due; then
    refresh_in_background
  fi
}

pin_is_met_by_staged_install() {
  [ -n "$1" ] && [ "$1" != "$data" ] && cmp -s "$root/package.json" "$1/package.json" && satisfies_pin "$root" "$1"
}

check_pin_in_background() {
  shipped_install_is_in_use && return 0
  active=$(active_install "$current" "$data")
  pin_is_met_by_staged_install "$active" && return 0
  take_lock || return 0
  if is_recent "$pin_attempt" "$pin_retry_minutes"; then
    release_lock
    return 0
  fi
  touch "$pin_attempt"
  [ -n "$active" ] && ! satisfies_pin "$root" "$active" && warn_below_pin "$active"
  run_held_install_in_background
}

event=${1:-}
if [ "$event" = session-start ]; then
  start_session
else
  check_pin_in_background
fi

active=$(active_install "$current" "$data" "$root")
if [ -n "$active" ] && [ -x "$active/node_modules/.bin/dash-hooks" ]; then
  exec "$active/node_modules/.bin/dash-hooks" "$@"
fi
exit 0

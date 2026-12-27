#!/bin/sh
unset CDPATH
exec 3>&1 1>&2

root=${CLAUDE_PLUGIN_ROOT:-}
data=${CLAUDE_PLUGIN_DATA:-}
configured_data=$data
if [ -z "$root" ] || [ -z "$data" ]; then
  echo "dash-mcp: CLAUDE_PLUGIN_ROOT and CLAUDE_PLUGIN_DATA must both be set; Claude Code sets them for the server of a plugin" >&2
  exit 1
fi
if ! mkdir -p "$data" || ! data=$(cd "$data" && pwd -P); then
  echo "dash-mcp: cannot use the plugin data folder $configured_data" >&2
  exit 1
fi

# shellcheck source-path=SCRIPTDIR source=active-install.sh
. "$(dirname "$0")/active-install.sh"

wait_seconds=${DASH_MCP_WAIT_SECONDS:-25}
case "$wait_seconds" in
  [0-9] | 1[0-9] | 2[0-5]) ;;
  *) wait_seconds=25 ;;
esac
retire_minutes=${DASH_HOOKS_RETIRE_MINUTES:-1440}
stamp="$data/refresh.stamp"
installs="$data/installs"
current="$data/current"

# shellcheck source-path=SCRIPTDIR source=plugin-install.sh
. "$(dirname "$0")/plugin-install.sh"

failed_install=
install_started=

find_ready_install() {
  active=$(active_install "$current" "$data" "$root")
  [ -n "$active" ] && [ -x "$active/node_modules/.bin/dash-hooks" ] || return 1
  [ "$active" != "$failed_install" ] || return 1
  satisfies_pin "$root" "$active" && return 0
  failed_install=$active
  return 1
}

report_install_not_ready() {
  message="dash-mcp: the Dash tools did not start because the plugin's dash-hooks install failed or was not ready. $data/install.log says how the install went. Reconnect in /mcp tries the install again."
  printf '%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$message" >>"$data/install.log" 2>/dev/null
  echo "$message" >&2
}

start_install_when_nothing_is_installing() {
  take_lock || return 0
  if find_ready_install; then
    release_lock
  else
    install_started=1
    run_held_install_in_background
  fi
}

install_ended_without_a_ready_install() {
  [ -n "$install_started" ] && ! lock_is_held && ! find_ready_install
}

trap 'exit 143' TERM
trap 'exit 130' INT
trap 'exit 129' HUP
deadline=$(($(date +%s) + wait_seconds))
until find_ready_install; do
  [ -n "$install_started" ] || start_install_when_nothing_is_installing
  if install_ended_without_a_ready_install || [ "$(date +%s)" -ge "$deadline" ]; then
    report_install_not_ready
    exit 1
  fi
  sleep 0.2
done

trap - TERM INT HUP
exec 1>&3 3>&- "$active/node_modules/.bin/dash-hooks" mcp "$@"

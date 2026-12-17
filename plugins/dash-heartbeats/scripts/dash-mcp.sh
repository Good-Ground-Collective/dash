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
current="$data/current"

failed_install=

find_ready_install() {
  active=$(active_install "$current" "$data")
  [ -n "$active" ] && [ -x "$active/node_modules/.bin/dash-hooks" ] || return 1
  [ "$active" != "$failed_install" ] || return 1
  satisfies_pin "$root" "$active" && return 0
  failed_install=$active
  return 1
}

report_install_not_ready() {
  message="dash-mcp: the Dash tools did not start because the plugin's dash-hooks install was not ready after $wait_seconds seconds. Reconnect in /mcp starts them once an install has succeeded. install.log in $data says how the install went."
  printf '%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$message" >>"$data/install.log" 2>/dev/null
  echo "$message" >&2
}

trap 'exit 143' TERM
trap 'exit 130' INT
trap 'exit 129' HUP
deadline=$(($(date +%s) + wait_seconds))
until find_ready_install; do
  if [ "$(date +%s)" -ge "$deadline" ]; then
    report_install_not_ready
    exit 1
  fi
  sleep 0.2
done

trap - TERM INT HUP
exec 1>&3 3>&- "$active/node_modules/.bin/dash-hooks" mcp "$@"

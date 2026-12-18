# shellcheck shell=sh
# shellcheck disable=SC2154 # root, data, installs, current, stamp and retire_minutes are assigned by the sourcing script, which sources active-install.sh first

lock="$data/install.lock"

run_npm() {
  npm install --prefix "$1" --omit=dev --ignore-scripts --no-audit --no-fund --loglevel=error
}

# record_lock_owner PID: names the process that holds install.lock, in a file that appears whole or not at all.
record_lock_owner() {
  printf '%s\n' "$1" >"$lock/owner.new" 2>/dev/null && mv "$lock/owner.new" "$lock/owner" 2>/dev/null
}

# record_own_pid_as_lock_owner: for a background subshell. It runs sh -c so that the PID it records is the subshell's, which $$ is not.
record_own_pid_as_lock_owner() {
  sh -c 'printf "%s\n" "$PPID" >"$1/owner.new" && mv "$1/owner.new" "$1/owner"' sh "$lock" 2>/dev/null
}

# lock_is_stale DIR: a lock is stale at once when the process it names is gone, and in any case after ten minutes, whether or not its owner is alive, as the older plugin scripts also decided. That bounds a lock held by a reused process ID, and one that names no process.
lock_is_stale() {
  if [ -f "$1/owner" ]; then
    read -r owner <"$1/owner" 2>/dev/null
    case "$owner" in
      '' | *[!0-9]*) ;;
      *) kill -0 "$owner" 2>/dev/null || return 0 ;;
    esac
  fi
  [ -n "$(find "$1" -maxdepth 0 -mmin +10 2>/dev/null)" ]
}

lock_is_held() {
  [ -d "$lock" ] && ! lock_is_stale "$lock"
}

# remove_stale_lock: moves a stale lock aside before deleting it, so that of several processes that find it stale only one removes it. If the aside lock turns out to be live, it is recreated only when no newer install.lock exists, and is never moved onto one, where it would nest inside it; otherwise it is discarded.
remove_stale_lock() {
  lock_is_stale "$lock" || return 1
  aside="$lock.stale-$$"
  mv "$lock" "$aside" 2>/dev/null || return 1

  if ! lock_is_stale "$aside"; then
    if mkdir "$lock" 2>/dev/null; then
      mv "$aside/owner" "$lock/owner" 2>/dev/null
    fi
    rm -rf "$aside"
    return 1
  fi
  rm -rf "$aside"
}

take_lock() {
  if ! mkdir "$lock" 2>/dev/null; then
    remove_stale_lock && mkdir "$lock" 2>/dev/null || return 1
  fi
  record_lock_owner "$$"
  return 0
}

release_lock() {
  rm -rf "$lock"
}

is_recent() {
  [ "$2" -gt 0 ] && [ -n "$(find "$1" -maxdepth 0 -mmin "-$2" 2>/dev/null)" ]
}

complete_install() {
  [ -x "$1/node_modules/.bin/dash-hooks" ] && satisfies_pin "$root" "$1"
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

# stage_and_swap: builds the install in a staging folder and makes it current only once it is complete. The caller holds install.lock.
stage_and_swap() {
  previous=$(active_install "$current" "$data")
  id="$(date +%s)-$$"
  stage="$installs/.staging-$id"
  remove_abandoned_and_retired_installs
  if mkdir -p "$stage" &&
    cp "$root/package.json" "$root/.npmrc" "$stage/" &&
    true >"$data/install.log" &&
    run_npm "$stage" >>"$data/install.log" 2>&1 &&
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

abandon_install_when_stopped() {
  [ -n "${stage:-}" ] && rm -rf "$stage"
  release_lock
  exit 143
}

# run_held_install_in_background: runs the install that the caller's install.lock covers in a detached process of its own, so it outlives a caller that is stopped or becomes a long-lived server. It never holds the caller's stdin, stdout, stderr or fd 3, and it is not the caller's child. It finishes the install, or on SIGTERM or SIGHUP removes its staging folder, and in both cases releases the lock.
run_held_install_in_background() {
  (
    (
      record_own_pid_as_lock_owner
      trap abandon_install_when_stopped TERM HUP
      stage_and_swap
      release_lock
    ) </dev/null >/dev/null 2>&1 3>&- &
  )
}

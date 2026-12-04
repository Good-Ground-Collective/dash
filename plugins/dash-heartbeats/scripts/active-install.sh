# shellcheck shell=sh
active_install() {
  if [ -d "$1/node_modules" ]; then
    (cd "$1" && pwd -P)
  elif [ -d "$2/node_modules" ]; then
    printf '%s\n' "$2"
  fi
}

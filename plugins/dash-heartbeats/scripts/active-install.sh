active_install() {
  if [ -d "$current/node_modules" ]; then
    (cd "$current" && pwd -P)
  elif [ -d "$data/node_modules" ]; then
    printf '%s\n' "$data"
  fi
}

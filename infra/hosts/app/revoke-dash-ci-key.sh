#!/usr/bin/env bash
# Removes the CI deploy key from the dash user's authorized_keys on dash-app.
# Run it only after a CI deploy has succeeded as deploy: it refuses unless the
# deploy user already holds the same key. Safe to re-run. See README.md.
set -euo pipefail

# shellcheck source-path=SCRIPTDIR source=lib.sh
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

need_tools ssh awk sed

deploy_keys="/home/${DEPLOY_USER}/.ssh/authorized_keys"

remote dash "$APP_HOST" "sudo test -s '${deploy_keys}'" ||
  die "deploy has no authorized_keys on ${APP_HOST}; run provision.sh and a CI deploy first"

while IFS= read -r key; do
  [ -n "$key" ] || continue
  blob="$(awk '{print $2}' <<<"$key")"
  remote dash "$APP_HOST" "sudo grep -qF -- '${blob}' '${deploy_keys}'" </dev/null ||
    die "deploy does not hold key ${blob:0:20}...; refusing to remove it from dash"
  remote dash "$APP_HOST" "bash -s -- '${blob}'" <<'REMOTE' ||
set -euo pipefail
blob="$1"
file="$HOME/.ssh/authorized_keys"
tmp="$(mktemp "$HOME/.ssh/authorized_keys.XXXXXX")"
trap 'rm -f "$tmp"' EXIT
status=0
grep -vF -- "$blob" "$file" >"$tmp" || status=$?
[ "$status" -le 1 ] || { echo "grep failed (exit ${status}); leaving ${file} alone" >&2; exit 1; }
[ -s "$tmp" ] || { echo "removing the key would leave ${file} empty; leaving it alone" >&2; exit 1; }
chmod 600 "$tmp"
mv -f "$tmp" "$file"
REMOTE
    die "could not remove key ${blob:0:20}... from dash"
  echo "removed key ${blob:0:20}... from dash"
done < <(deploy_public_keys)

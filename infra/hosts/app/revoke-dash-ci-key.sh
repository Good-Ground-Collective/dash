#!/usr/bin/env bash
# Removes the CI deploy key from the dash user's authorized_keys on dash-app.
# Run it only after a CI deploy has succeeded as deploy: it refuses unless the
# deploy user already holds the same key. Safe to re-run. See README.md.
set -euo pipefail

# shellcheck source-path=SCRIPTDIR source=lib.sh
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

need_tools ssh awk sed

remote dash "$APP_HOST" 'sudo test -s /home/deploy/.ssh/authorized_keys' ||
  die "deploy has no authorized_keys on ${APP_HOST}; run provision.sh and a CI deploy first"

while IFS= read -r key; do
  [ -n "$key" ] || continue
  blob="$(awk '{print $2}' <<<"$key")"
  remote dash "$APP_HOST" "sudo grep -qF -- '${blob}' /home/deploy/.ssh/authorized_keys" ||
    die "deploy does not hold key ${blob:0:20}...; refusing to remove it from dash"
  remote dash "$APP_HOST" "tmp=\$(mktemp) && { grep -vF -- '${blob}' ~/.ssh/authorized_keys >\"\$tmp\" || true; } && cat \"\$tmp\" >~/.ssh/authorized_keys && rm -f \"\$tmp\""
  echo "removed key ${blob:0:20}... from dash"
done < <(deploy_public_keys)

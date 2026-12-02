#!/usr/bin/env bash
# Creates the lower-privileged CI deploy user on dash-app. Run from an admin
# machine on the tailnet. Safe to re-run, and safe to run while CI still
# deploys as dash: it never touches the dash user's keys. See README.md.
set -euo pipefail

# shellcheck source-path=SCRIPTDIR source=lib.sh
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

need_tools ssh awk sed base64

options="$(deploy_key_options)"
[ -n "$options" ] || die "no deploy_key_options in infra/tofu/main.tf"
case "$options" in
  from=*) ;;
  *) die "deploy_key_options must start with a from= restriction" ;;
esac

key_lines=""
while IFS= read -r key; do
  [ -n "$key" ] || continue
  key_lines+="${options} ${key}"$'\n'
done < <(deploy_public_keys)
[ -n "$key_lines" ] || die "no deploy_ssh_public_keys in infra/tofu/variables.tf"

encoded="$(printf '%s' "$key_lines" | base64 | tr -d '\n')"
remote dash "$APP_HOST" "sudo bash -s -- '${DEPLOY_USER}' '${encoded}'" <"${HERE}/remote/setup.sh"
echo "done"

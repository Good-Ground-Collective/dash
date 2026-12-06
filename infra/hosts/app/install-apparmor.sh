#!/usr/bin/env bash
# Installs and loads the AppArmor profile that lets the artifact renderer's
# Chromium headless shell create its sandbox's user namespaces on dash-app.
# Run from an admin machine on the tailnet before the first renderer deploy,
# and again whenever the profile changes. Safe to re-run. See README.md.
set -euo pipefail

# shellcheck source-path=SCRIPTDIR source=lib.sh
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

need_tools ssh

profile=dash-chrome-headless-shell
remote dash "$APP_HOST" \
  "sudo install -m 0644 /dev/stdin /etc/apparmor.d/${profile} && sudo apparmor_parser -r -W /etc/apparmor.d/${profile}" \
  <"${HERE}/apparmor/${profile}"
echo "done"

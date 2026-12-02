# Shared helpers for provision.sh and revoke-dash-ci-key.sh. Sourced, not run.
# shellcheck shell=bash disable=SC2034 # APP_HOST and DEPLOY_USER are read only by provision.sh and revoke-dash-ci-key.sh, which source this file

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TOFU_DIR="${HERE}/../../tofu"
APP_HOST="${DASH_APP_HOST:-dash-app}"
DEPLOY_USER=deploy

die() {
  echo "error: $*" >&2
  exit 1
}

need_tools() {
  local t
  for t in "$@"; do command -v "$t" >/dev/null || die "$t is required"; done
}

remote() {
  local user="$1" host="$2"
  shift 2
  ssh -o BatchMode=yes -o ConnectTimeout=15 "${user}@${host}" "$@"
}

# Public keys CI deploys with, one per line, from infra/tofu/variables.tf.
deploy_public_keys() {
  awk '
    /^variable "deploy_ssh_public_keys"/ { in_var = 1 }
    in_var && match($0, /"ssh-[^"]+"/) { print substr($0, RSTART + 1, RLENGTH - 2) }
    in_var && /^}/ { in_var = 0 }
  ' "${TOFU_DIR}/variables.tf"
}

# The from= and no-* options for CI keys, from infra/tofu/main.tf.
deploy_key_options() {
  sed -nE 's/^[[:space:]]*deploy_key_options[[:space:]]*=[[:space:]]*"(.*)"$/\1/p' "${TOFU_DIR}/main.tf" |
    sed 's/\\"/"/g'
}

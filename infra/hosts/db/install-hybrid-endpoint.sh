#!/usr/bin/env bash
set -euo pipefail

here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source-path=SCRIPTDIR source=lib.sh
. "$here/lib.sh"
remote() {
  local target=$1
  shift
  ssh -o BatchMode=yes -o StrictHostKeyChecking=yes -o UpdateHostKeys=no "dash@$target" "$@"
}
host=${DASH_DB_HOST:-dash-db}
image=haproxy@sha256:6e68cf7542cc9e23f052ce6bf95af9d3373685fe1f766caa58a6620188f34099
need_tools docker ssh tar
bundle=$(push_bundle "$host")
container=
stage=
cleanup() {
  [ -z "$container" ] || docker rm -f "$container" >/dev/null 2>&1 || true
  [ -z "$stage" ] || remote "$host" "sudo rm -rf -- '$stage'" </dev/null || true
  remote "$host" "rm -rf -- '$bundle'" </dev/null || true
}
trap cleanup EXIT

[ "$(remote "$host" 'uname -m' </dev/null)" = x86_64 ] || die 'hybrid endpoint requires linux/amd64'
if ! remote "$host" 'sudo test -d /opt/dash-db-hybrid/rootfs' </dev/null; then
  docker pull --platform linux/amd64 "$image" >/dev/null
  container=$(docker create --platform linux/amd64 "$image")
  stage=$(remote "$host" 'sudo install -d -m 0755 /opt/dash-db-hybrid && sudo mktemp -d /opt/dash-db-hybrid/.rootfs.XXXXXX' </dev/null)
  docker export "$container" | remote "$host" "sudo tar -C '$stage' -xf -"
fi
remote "$host" "sudo bash '$bundle/remote/install-hybrid-endpoint.sh' '$stage' '$image'"

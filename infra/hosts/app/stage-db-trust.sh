#!/usr/bin/env bash
# Stage PostgreSQL's public certificate and DNS identity before rolling Mission Control.
# Publish both files with one rename. Re-runs compare existing trust before returning.
set -euo pipefail
db=${DASH_DB_HOST:-dash-db}
app=${DASH_APP_HOST:-dash-app}
ssh_opts=(-o BatchMode=yes -o StrictHostKeyChecking=yes -o UpdateHostKeys=no)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

ssh "${ssh_opts[@]}" "dash@$db" 'tailscale status --json' |
  jq -er '.Self.DNSName | rtrimstr(".")' >"$tmp/hostname"
ssh "${ssh_opts[@]}" "dash@$db" '
  set -eu
  cert=$(sudo -n -u postgres psql -XAtc "SHOW ssl_cert_file")
  case "$cert" in
    /*) ;;
    *) cert="$(sudo -n -u postgres psql -XAtc "SHOW data_directory")/$cert" ;;
  esac
  sudo -n openssl x509 -in "$cert" -outform PEM
' >"$tmp/server.pem"
COPYFILE_DISABLE=1 tar -C "$tmp" -cf - hostname server.pem |
  ssh "${ssh_opts[@]}" "dash@$app" '
    set -eu
    dir=$(mktemp -d)
    trap "rm -rf -- $dir" EXIT
    tar --warning=no-unknown-keyword -xf - -C "$dir" hostname server.pem
    openssl verify -purpose sslserver -verify_hostname "$(cat "$dir/hostname")" \
      -CAfile "$dir/server.pem" "$dir/server.pem"
    sudo -n install -d -m 0755 /etc/dash
    target=/etc/dash/db-tls
    stage=$(sudo -n mktemp -d /etc/dash/.db-tls.XXXXXX)
    trap "sudo -n rm -rf -- $stage; rm -rf -- $dir" EXIT
    sudo -n install -m 0644 "$dir/hostname" "$dir/server.pem" "$stage/"
    sudo -n chmod 0755 "$stage"
    if [ ! -f "$target/hostname" ]; then
      sudo -n mv -T "$stage" "$target" || test -f "$target/hostname"
    fi
    cmp "$dir/hostname" "$target/hostname" && cmp "$dir/server.pem" "$target/server.pem" || {
      echo "Existing database trust differs. Follow the rotation runbook." >&2
      exit 1
    }
  '

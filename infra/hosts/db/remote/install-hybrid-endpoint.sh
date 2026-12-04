#!/usr/bin/env bash
set -euo pipefail

stage=${1:-}
image=${2:?pinned image digest required}
[[ $image =~ ^haproxy@sha256:[a-f0-9]{64}$ ]]
src=$(cd "$(dirname "${BASH_SOURCE[0]}")/../files" && pwd)
conf=/etc/postgresql/18/main/pg_hba.conf
rootfs=/opt/dash-db-hybrid/rootfs
dropin=/etc/systemd/system/postgresql@18-main.service.d/60-dash-hybrid.conf
unit=dash-db-hybrid.service
[ "$(id -u)" = 0 ] || exit 1
systemctl is-active --quiet postgresql@18-main.service
command -v nft >/dev/null
command -v flock >/dev/null
exec 9>/run/lock/dash-db-hybrid.lock
flock -n 9 || { echo 'Hybrid service or installer is starting' >&2; exit 1; }

expected=$(mktemp)
backup=
new_dropin=0
activation_started=0
complete=0
new_ca_config=0
ca_config=/etc/postgresql/18/main/conf.d/60-dash-hybrid-ca.conf
cleanup() {
  if [ "$complete" = 0 ] && [ "$activation_started" = 1 ]; then
    if [ "$new_dropin" = 1 ]; then
      rm -f "$dropin"
      systemctl daemon-reload || true
    fi
    systemctl stop "$unit" || true
  fi
  if [ "$complete" = 0 ] && [ "$new_ca_config" = 1 ]; then
    rm -f "$ca_config"
    if systemctl reload postgresql@18-main.service; then
      for _ in {1..50}; do
        current_ca=$(runuser -u postgres -- psql -XAtq -v ON_ERROR_STOP=1 -d postgres -c 'SHOW ssl_ca_file') || break
        [ -n "$current_ca" ] || break
        sleep 0.1
      done
      [ -z "${current_ca:-}" ] || echo 'Could not confirm removal of the hybrid client CA' >&2
    else
      echo 'Could not reload PostgreSQL after removing the hybrid client CA' >&2
    fi
  fi
  rm -f "$expected"
  [ -z "$backup" ] || rm -f "$backup"
}
trap cleanup EXIT

sed '$d' "$src/pg_hba.conf" | sed '$d' >"$expected"
if ! cmp -s "$src/pg_hba.conf" "$conf" && ! cmp -s "$expected" "$conf"; then
  echo 'Unexpected HBA; review before installing hybrid admission' >&2
  exit 1
fi
if [ -e "$dropin" ] && ! cmp -s "$src/hybrid/postgresql-hybrid.conf" "$dropin"; then
  echo 'Unexpected PostgreSQL hybrid drop-in; review before installing' >&2
  exit 1
fi
state=$(systemctl show "$unit" --property=ActiveState --value)
load=$(systemctl show "$unit" --property=LoadState --value)
job=$(systemctl show "$unit" --property=Job --value)
if [ -z "$state" ] && [ "$load" = not-found ]; then state=inactive; fi
case "$state" in inactive|failed) ;; *) echo 'Hybrid service is not stopped; return clients to direct and stop it before installing' >&2; exit 1 ;; esac
[ -z "$job" ] || { echo 'Hybrid service has a queued job; retry when it is stopped' >&2; exit 1; }
if [ -d "$rootfs" ] && { [ ! -f "$rootfs/.dash-image" ] || [ "$(cat "$rootfs/.dash-image")" != "$image" ]; }; then
  echo 'Installed hybrid rootfs has no matching pinned digest; follow the replacement runbook' >&2
  exit 1
fi

if [ ! -d "$rootfs" ]; then
  case "$stage" in /opt/dash-db-hybrid/.rootfs.*) ;; *) exit 1 ;; esac
  [ -x "$stage/usr/local/sbin/haproxy" ]
  printf '%s\n' "$image" >"$stage/.dash-image"
  chown -R root:root "$stage"
  chmod -R go-w "$stage"
  chmod 0755 "$stage"
  mv -T "$stage" "$rootfs"
fi
chown root:root "$rootfs"
chmod 0755 "$rootfs"
getent passwd dash-db-hybrid >/dev/null || useradd --system --user-group --no-create-home --shell /usr/sbin/nologin dash-db-hybrid
install -d -m 0755 /etc/dash/db-hybrid /etc/systemd/system/postgresql@18-main.service.d
install -m 0644 "$src/hybrid/haproxy.cfg" /etc/dash/db-hybrid/haproxy.cfg
install -m 0755 "$src/hybrid/dash-db-hybrid-admission" /usr/local/sbin/dash-db-hybrid-admission
install -m 0644 "$src/hybrid/dash-db-hybrid.service" "/etc/systemd/system/$unit"
had_ca_config=0
[ ! -e "$ca_config" ] || had_ca_config=1
bash "$(dirname "${BASH_SOURCE[0]}")/install-hybrid-identity.sh"
[ "$had_ca_config" = 1 ] || new_ca_config=1

if ! cmp -s "$src/pg_hba.conf" "$conf"; then
  backup=$(mktemp "${conf}.backup.XXXXXX")
  cp -p "$conf" "$backup"
  install -m 0640 -o postgres -g postgres "$src/pg_hba.conf" "${conf}.new"
  mv -f "${conf}.new" "$conf"
  if ! errors=$(runuser -u postgres -- psql -XAtq -v ON_ERROR_STOP=1 -d postgres -c 'SELECT count(*) FROM pg_hba_file_rules WHERE error IS NOT NULL') || [ "$errors" != 0 ] || ! systemctl reload postgresql@18-main.service; then
    mv -f "$backup" "$conf"
    systemctl reload postgresql@18-main.service || true
    exit 1
  fi
fi
systemctl daemon-reload
activation_started=1
flock -u 9
systemctl start "$unit"
if [ ! -e "$dropin" ]; then
  new_dropin=1
  install -m 0644 "$src/hybrid/postgresql-hybrid.conf" "$dropin"
  systemctl daemon-reload
fi
complete=1

#!/usr/bin/env bash
set -euo pipefail
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
export TEST_STATE="$tmp/state" TEST_ROOT="$tmp"
mkdir -p "$tmp/bin" "$TEST_STATE" "$tmp/bundle/remote" "$tmp/etc/postgresql/18/main" "$tmp/opt/dash-db-hybrid/rootfs" "$tmp/usr/local/sbin" "$tmp/run/lock"
chmod 0700 "$tmp/opt/dash-db-hybrid/rootfs"
image=haproxy@sha256:6e68cf7542cc9e23f052ce6bf95af9d3373685fe1f766caa58a6620188f34099
printf '%s\n' "$image" >"$tmp/opt/dash-db-hybrid/rootfs/.dash-image"
cp -R "$here/files" "$tmp/bundle/files"
sed -e "s|/etc/|$tmp/etc/|g" -e "s|/opt/|$tmp/opt/|g" -e "s|/usr/local/sbin/|$tmp/usr/local/sbin/|g" -e "s|/run/lock/|$tmp/run/lock/|g" "$here/remote/install-hybrid-endpoint.sh" >"$tmp/bundle/remote/install.sh"
export PATH="$tmp/bin:$PATH"
cat >"$tmp/bundle/remote/install-hybrid-identity.sh" <<'STUB'
#!/usr/bin/env bash
mkdir -p "$TEST_ROOT/etc/postgresql/18/main/conf.d"
touch "$TEST_ROOT/etc/postgresql/18/main/conf.d/60-dash-hybrid-ca.conf"
STUB
cat >"$tmp/bin/id" <<'STUB'
#!/usr/bin/env bash
echo 0
STUB
cat >"$tmp/bin/chown" <<'STUB'
#!/usr/bin/env bash
exit 0
STUB
cat >"$tmp/bin/getent" <<'STUB'
#!/usr/bin/env bash
exit 0
STUB
cat >"$tmp/bin/nft" <<'STUB'
#!/usr/bin/env bash
exit 0
STUB
cat >"$tmp/bin/flock" <<'STUB'
#!/usr/bin/env bash
exit 0
STUB
cat >"$tmp/bin/runuser" <<'STUB'
#!/usr/bin/env bash
case "${*: -1}" in 'SHOW ssl_ca_file') if [ -f "$TEST_ROOT/etc/postgresql/18/main/conf.d/60-dash-hybrid-ca.conf" ]; then echo /hybrid/ca.pem; fi ;; *) echo 0 ;; esac
STUB
cat >"$tmp/bin/install" <<'STUB'
#!/usr/bin/env bash
args=()
while [ "$#" -gt 0 ]; do
  case "$1" in -o|-g) shift 2 ;; *) args+=("$1"); shift ;; esac
done
/usr/bin/install "${args[@]}"
STUB
cat >"$tmp/bin/systemctl" <<'STUB'
#!/usr/bin/env bash
printf '%s\n' "$*" >>"$TEST_STATE/systemctl"
case "$*" in
  'is-active --quiet postgresql@18-main.service') exit 0 ;;
  'show dash-db-hybrid.service --property=ActiveState --value')
    if [ -f "$TEST_STATE/active" ]; then echo active; elif [ -f "$TEST_STATE/activating" ]; then echo activating; else echo inactive; fi ;;
  'show dash-db-hybrid.service --property=LoadState --value') echo loaded ;;
  'show dash-db-hybrid.service --property=Job --value')
    if [ -f "$TEST_STATE/job" ]; then echo 17; fi ;;
  'reload postgresql@18-main.service')
    if [ -f "$TEST_STATE/fail-pg-reload" ]; then rm "$TEST_STATE/fail-pg-reload"; exit 1; fi ;;
  'start dash-db-hybrid.service') [ ! -f "$TEST_STATE/fail-start" ] ;;
  'daemon-reload')
    if [ -f "$TEST_STATE/fail-reload" ] && [ -f "$TEST_STATE/reloaded" ]; then
      rm "$TEST_STATE/fail-reload"
      exit 1
    fi
    touch "$TEST_STATE/reloaded"
    ;;
  *) exit 0 ;;
esac
STUB
chmod +x "$tmp/bin/"*
conf="$tmp/etc/postgresql/18/main/pg_hba.conf"
dropin="$tmp/etc/systemd/system/postgresql@18-main.service.d/60-dash-hybrid.conf"
printf 'unexpected\n' >"$conf"
if bash "$tmp/bundle/remote/install.sh" "" "$image"; then
  echo 'unexpected HBA was accepted' >&2
  exit 1
fi
test ! -e "$tmp/etc/systemd/system/dash-db-hybrid.service"
test ! -e "$dropin"
cp "$here/files/pg_hba.conf" "$conf"
touch "$TEST_STATE/active"
if bash "$tmp/bundle/remote/install.sh" "" "$image"; then
  echo 'active service was accepted' >&2
  exit 1
fi
test ! -e "$tmp/etc/systemd/system/dash-db-hybrid.service"
rm "$TEST_STATE/active"
touch "$TEST_STATE/activating"
if bash "$tmp/bundle/remote/install.sh" "" "$image"; then
  echo 'activating service was accepted' >&2; exit 1
fi
rm "$TEST_STATE/activating"
touch "$TEST_STATE/job"
if bash "$tmp/bundle/remote/install.sh" "" "$image"; then
  echo 'queued service job was accepted' >&2; exit 1
fi
rm "$TEST_STATE/job"
rm "$tmp/opt/dash-db-hybrid/rootfs/.dash-image"
if bash "$tmp/bundle/remote/install.sh" "" "$image"; then
  echo 'unrecorded rootfs was accepted' >&2
  exit 1
fi
test ! -e "$tmp/etc/systemd/system/dash-db-hybrid.service"
printf 'wrong digest\n' >"$tmp/opt/dash-db-hybrid/rootfs/.dash-image"
if bash "$tmp/bundle/remote/install.sh" "" "$image"; then
  echo 'mismatched rootfs was accepted' >&2
  exit 1
fi
test ! -e "$tmp/etc/systemd/system/dash-db-hybrid.service"
printf '%s\n' "$image" >"$tmp/opt/dash-db-hybrid/rootfs/.dash-image"
sed '$d' "$here/files/pg_hba.conf" | sed '$d' >"$conf"
cp "$conf" "$tmp/original-hba"
touch "$TEST_STATE/fail-pg-reload"
if bash "$tmp/bundle/remote/install.sh" "" "$image"; then
  echo 'failed PostgreSQL reload was accepted' >&2; exit 1
fi
cmp "$tmp/original-hba" "$conf"
test ! -e "$tmp/etc/postgresql/18/main/conf.d/60-dash-hybrid-ca.conf"
bash "$tmp/bundle/remote/install.sh" "" "$image"
cmp "$here/files/pg_hba.conf" "$conf"
rm -f "$dropin" "$TEST_STATE/reloaded"
touch "$TEST_STATE/fail-start"
if bash "$tmp/bundle/remote/install.sh" "" "$image"; then
  echo 'failed activation was accepted' >&2
  exit 1
fi
test ! -e "$dropin"
if grep -q '^enable ' "$TEST_STATE/systemctl"; then
  echo 'failed activation enabled the service' >&2
  exit 1
fi
rm "$TEST_STATE/fail-start" "$TEST_STATE/reloaded"
touch "$TEST_STATE/fail-reload"
if bash "$tmp/bundle/remote/install.sh" "" "$image"; then
  echo 'failed drop-in reload was accepted' >&2
  exit 1
fi
test ! -e "$dropin"
rootfs="$tmp/opt/dash-db-hybrid/rootfs"
test "$(find "$rootfs" -prune -type d -perm 0755 -print)" = "$rootfs"
rm -f "$TEST_STATE/reloaded"
bash "$tmp/bundle/remote/install.sh" "" "$image"
test -f "$dropin"
touch "$TEST_STATE/active"
printf '\nchanged\n' >>"$tmp/bundle/files/hybrid/haproxy.cfg"
if bash "$tmp/bundle/remote/install.sh" "" "$image"; then
  echo 'active service accepted changed configuration' >&2
  exit 1
fi
cmp "$here/files/hybrid/haproxy.cfg" "$tmp/etc/dash/db-hybrid/haproxy.cfg"
echo 'hybrid installer failure paths passed'

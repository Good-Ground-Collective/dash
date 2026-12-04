#!/usr/bin/env bash
set -euo pipefail
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
export TEST_STATE="$tmp/state"
mkdir -p "$tmp/bin" "$TEST_STATE" "$tmp/bundle/remote" "$tmp/etc/postgresql/18/main" "$tmp/opt/dash-db-hybrid/rootfs" "$tmp/usr/local/sbin"
chmod 0700 "$tmp/opt/dash-db-hybrid/rootfs"
cp -R "$here/files" "$tmp/bundle/files"
sed -e "s|/etc/|$tmp/etc/|g" -e "s|/opt/|$tmp/opt/|g" -e "s|/usr/local/sbin/|$tmp/usr/local/sbin/|g" "$here/remote/install-hybrid-endpoint.sh" >"$tmp/bundle/remote/install.sh"
export PATH="$tmp/bin:$PATH"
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
cat >"$tmp/bin/systemctl" <<'STUB'
#!/usr/bin/env bash
printf '%s\n' "$*" >>"$TEST_STATE/systemctl"
case "$*" in
  'is-active --quiet postgresql@18-main.service') exit 0 ;;
  'is-active --quiet dash-db-hybrid.service') exit 1 ;;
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
if bash "$tmp/bundle/remote/install.sh"; then
  echo 'unexpected HBA was accepted' >&2
  exit 1
fi
test ! -e "$tmp/etc/systemd/system/dash-db-hybrid.service"
test ! -e "$dropin"
cp "$here/files/pg_hba.conf" "$conf"
touch "$TEST_STATE/fail-start"
if bash "$tmp/bundle/remote/install.sh"; then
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
if bash "$tmp/bundle/remote/install.sh"; then
  echo 'failed drop-in reload was accepted' >&2
  exit 1
fi
test ! -e "$dropin"
test "$(stat -f %Lp "$tmp/opt/dash-db-hybrid/rootfs" 2>/dev/null || stat -c %a "$tmp/opt/dash-db-hybrid/rootfs")" = 755
rm -f "$TEST_STATE/reloaded"
bash "$tmp/bundle/remote/install.sh"
test -f "$dropin"
echo 'hybrid installer failure paths passed'

#!/usr/bin/env bash
set -euo pipefail
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
export TEST_STATE="$tmp/state"
mkdir -p "$tmp/bin" "$TEST_STATE"
export PATH="$tmp/bin:$PATH"
sed "s|runtime=/run/dash-db-hybrid|runtime=$tmp/runtime|" "$here/files/hybrid/dash-db-hybrid-admission" >"$tmp/admission"
cat >"$tmp/bin/id" <<'STUB'
#!/usr/bin/env bash
echo 1234
STUB
cat >"$tmp/bin/nft" <<'STUB'
#!/usr/bin/env bash
case "$1 $2" in
  'list table') test -f "$TEST_STATE/guard" ;;
  '-f -')
    rules=$(cat)
    [ ! -f "$TEST_STATE/fail-nft" ] || exit 1
    case "$rules" in
      *'add chain inet dash_db_hybrid output { type filter hook output priority 0; policy accept; }'*'ip saddr 127.0.0.42 tcp dport 5432 meta skuid != 1234 drop'*) ;;
      *) exit 1 ;;
    esac
    if [ -f "$TEST_STATE/guard" ]; then
      [[ "$rules" = *'delete table inet dash_db_hybrid'* ]] || exit 1
    fi
    printf guarded >"$TEST_STATE/guard"
    ;;
  'delete table') rm "$TEST_STATE/guard" ;;
  *) exit 1 ;;
esac
STUB
cat >"$tmp/bin/runuser" <<'STUB'
#!/usr/bin/env bash
case "${*: -1}" in
  *'count(*)'*)
    if [ -f "$TEST_STATE/invalid-hba" ]; then echo 1; else echo 0; fi
    ;;
  *'pg_reload_conf()'*)
    if [ -f "$TEST_STATE/fail" ]; then exit 1; fi
    if [ -f "$TEST_STATE/reject-after-reload" ]; then touch "$TEST_STATE/invalid-hba"; fi
    echo t
    ;;
  *' > '*) echo t ;;
  *'pg_conf_load_time()'*) echo 12345.1 ;;
  *) exit 1 ;;
esac
STUB
chmod +x "$tmp/bin/"*
bash "$tmp/admission" guard
printf stale >"$TEST_STATE/guard"
bash "$tmp/admission" enable
[ "$(cat "$TEST_STATE/guard")" = guarded ]
test -f "$tmp/runtime/pg_hba.conf"
grep -Fxq 'hostssl mission_control mission_control 127.0.0.42/32 scram-sha-256 clientcert=verify-full' "$tmp/runtime/pg_hba.conf"
printf malformed >"$TEST_STATE/guard"
touch "$TEST_STATE/fail-nft"
if bash "$tmp/admission" enable; then
  echo 'enable succeeded without installing the guard' >&2
  exit 1
fi
test ! -f "$tmp/runtime/pg_hba.conf"
[ "$(cat "$TEST_STATE/guard")" = malformed ]
rm "$TEST_STATE/fail-nft"
bash "$tmp/admission" enable
[ "$(cat "$TEST_STATE/guard")" = guarded ]
touch "$TEST_STATE/fail"
if bash "$tmp/admission" disable; then
  echo 'disable succeeded when PostgreSQL reload failed' >&2
  exit 1
fi
test ! -f "$tmp/runtime/pg_hba.conf"
test -f "$TEST_STATE/guard"
rm "$TEST_STATE/fail"
bash "$tmp/admission" enable
touch "$TEST_STATE/invalid-hba"
if bash "$tmp/admission" disable; then
  echo 'disable succeeded with invalid HBA' >&2
  exit 1
fi
test -f "$TEST_STATE/guard"
rm "$TEST_STATE/invalid-hba"
bash "$tmp/admission" enable
touch "$TEST_STATE/reject-after-reload"
if bash "$tmp/admission" disable; then
  echo 'disable succeeded when HBA became invalid during reload' >&2
  exit 1
fi
test -f "$TEST_STATE/guard"
rm "$TEST_STATE/reject-after-reload" "$TEST_STATE/invalid-hba"
bash "$tmp/admission" disable
test ! -f "$TEST_STATE/guard"
test ! -f "$tmp/runtime/pg_hba.conf"
bash "$tmp/admission" disable
bash "$tmp/admission" guard
bash "$tmp/admission" enable
bash "$tmp/admission" disable
test ! -f "$TEST_STATE/guard"
test ! -f "$tmp/runtime/pg_hba.conf"
echo 'hybrid admission lifecycle passed'

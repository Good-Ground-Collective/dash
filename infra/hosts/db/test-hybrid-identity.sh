#!/usr/bin/env bash
set -euo pipefail
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
export TEST_STATE="$tmp/state" TEST_ROOT="$tmp"
mkdir -p "$tmp/bin" "$TEST_STATE" "$tmp/etc/postgresql/18/main/conf.d"
sed "s|/etc/|$tmp/etc/|g" "$here/remote/install-hybrid-identity.sh" >"$tmp/identity.sh"
export PATH="$tmp/bin:$PATH"
cat >"$tmp/bin/runuser" <<'STUB'
#!/usr/bin/env bash
case "${*: -1}" in
  'SHOW ssl_ca_file')
    if [ -f "$TEST_STATE/foreign" ]; then echo /foreign/ca.pem
    elif [ -f "$TEST_STATE/loaded" ]; then echo "$TEST_ROOT/etc/dash/db-hybrid/identity/ca.pem"
    fi ;;
  *'pg_file_settings'*) echo 0 ;;
  *) exit 1 ;;
esac
STUB
cat >"$tmp/bin/systemctl" <<'STUB'
#!/usr/bin/env bash
if [ -f "$TEST_STATE/fail" ]; then rm "$TEST_STATE/fail"; exit 1; fi
if [ -f "$TEST_ROOT/etc/postgresql/18/main/conf.d/60-dash-hybrid-ca.conf" ]; then
  touch "$TEST_STATE/loaded"
else
  rm -f "$TEST_STATE/loaded"
fi
STUB
cat >"$tmp/bin/mv" <<'STUB'
#!/usr/bin/env bash
if [ "${1:-}" = -T ]; then shift; fi
/bin/mv "$@"
STUB
chmod +x "$tmp/bin/"*
touch "$TEST_STATE/foreign"
if bash "$tmp/identity.sh"; then echo 'foreign CA was accepted' >&2; exit 1; fi
test ! -e "$tmp/etc/dash/db-hybrid/identity"
rm "$TEST_STATE/foreign"
touch "$TEST_STATE/fail"
if bash "$tmp/identity.sh"; then echo 'failed reload was accepted' >&2; exit 1; fi
test ! -e "$tmp/etc/postgresql/18/main/conf.d/60-dash-hybrid-ca.conf"
bash "$tmp/identity.sh"
identity="$tmp/etc/dash/db-hybrid/identity"
test ! -e "$identity/ca.key"
openssl verify -purpose sslclient -CAfile "$identity/ca.pem" "$identity/client.pem" >/dev/null
openssl x509 -in "$identity/client.pem" -noout -text | grep -q 'id-ecPublicKey'
openssl x509 -in "$identity/ca.pem" -noout -text | grep -q 'id-ecPublicKey'
bash "$tmp/identity.sh"
echo 'hybrid identity lifecycle passed'

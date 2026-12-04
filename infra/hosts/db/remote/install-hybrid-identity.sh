#!/usr/bin/env bash
set -euo pipefail
identity=/etc/dash/db-hybrid/identity
config=/etc/postgresql/18/main/conf.d/60-dash-hybrid-ca.conf
ca=$identity/ca.pem
query() { runuser -u postgres -- psql -XAtq -v ON_ERROR_STOP=1 -d postgres -c "$1"; }
current=$(query 'SHOW ssl_ca_file')
[ -z "$current" ] || [ "$current" = "$ca" ] || { echo 'Existing PostgreSQL client CA requires operator review' >&2; exit 1; }
other=$(query "SELECT count(*) FROM pg_file_settings WHERE name = 'ssl_ca_file' AND sourcefile <> '$config'")
[ "$other" = 0 ] || { echo 'Existing PostgreSQL client CA configuration requires operator review' >&2; exit 1; }
expected=$(mktemp)
stage=
new_config=0
complete=0
cleanup() {
  if [ "$complete" = 0 ] && [ "$new_config" = 1 ]; then
    rm -f "$config"
    systemctl reload postgresql@18-main.service || true
  fi
  rm -f "$expected"
  [ -z "$stage" ] || rm -rf "$stage"
}
trap cleanup EXIT
printf "ssl_ca_file = '%s'\n" "$ca" >"$expected"
if [ -e "$config" ] && ! cmp -s "$expected" "$config"; then
  echo 'Existing hybrid CA configuration differs' >&2
  exit 1
fi
install -d -m 0755 /etc/dash/db-hybrid
if [ -e "$config" ] && [ "$current" != "$ca" ]; then
  echo 'Hybrid CA file exists but is not loaded; review it before installing' >&2
  exit 1
fi
if [ ! -d "$identity" ]; then
  stage=$(mktemp -d /etc/dash/db-hybrid/.identity.XXXXXX)
  openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -days 3650 -subj '/CN=Dash hybrid client CA' -addext 'basicConstraints=critical,CA:TRUE' -addext 'keyUsage=critical,keyCertSign,cRLSign' -keyout "$stage/ca.key" -out "$stage/ca.pem" >/dev/null 2>&1
  openssl req -new -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -subj '/CN=mission_control' -keyout "$stage/client.key" -out "$stage/client.csr" >/dev/null 2>&1
  printf 'basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature\nextendedKeyUsage=clientAuth\n' >"$stage/client.ext"
  openssl x509 -req -in "$stage/client.csr" -CA "$stage/ca.pem" -CAkey "$stage/ca.key" -CAcreateserial -days 825 -extfile "$stage/client.ext" -out "$stage/client.pem" >/dev/null 2>&1
  rm -f "$stage/client.csr" "$stage/client.ext" "$stage/ca.srl"
  rm "$stage/ca.key"
  chmod 0600 "$stage/client.key"
  chmod 0644 "$stage/ca.pem" "$stage/client.pem"
  chmod 0755 "$stage"
  mv -T "$stage" "$identity"
  stage=
fi
openssl verify -purpose sslclient -CAfile "$ca" "$identity/client.pem" >/dev/null
[ "$(openssl x509 -in "$identity/client.pem" -noout -subject -nameopt RFC2253 | sed 's/^subject= *//')" = 'CN=mission_control' ]
[ "$(openssl x509 -in "$identity/client.pem" -pubkey -noout)" = "$(openssl pkey -in "$identity/client.key" -pubout)" ]
if [ ! -e "$config" ]; then
  new_config=1
  install -m 0644 "$expected" "$config"
fi
errors=$(query "SELECT count(*) FROM pg_file_settings WHERE error IS NOT NULL")
[ "$errors" = 0 ]
if [ "$current" != "$ca" ]; then
  systemctl reload postgresql@18-main.service
  for _ in {1..50}; do
    current=$(query 'SHOW ssl_ca_file')
    [ "$current" != "$ca" ] || break
    sleep 0.1
  done
fi
[ "$current" = "$ca" ] || { echo 'PostgreSQL did not load the hybrid client CA' >&2; exit 1; }
complete=1

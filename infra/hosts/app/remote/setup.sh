#!/usr/bin/env bash
# Creates the CI deploy user on dash-app. Runs as root, started by
# provision.sh. Safe to re-run.
# Usage: setup.sh <username> <base64 of the authorized_keys lines>
set -euo pipefail

USERNAME="${1:?username}"
KEYS_B64="${2:?base64 authorized_keys lines}"

command -v docker >/dev/null || { echo "docker is not installed on this box; deploy cannot run containers" >&2; exit 1; }
getent group docker >/dev/null || { echo "no docker group on this box" >&2; exit 1; }

keys="$(printf '%s' "$KEYS_B64" | base64 -d)"
[ -n "$(grep -v '^$' <<<"$keys" || true)" ] || { echo "no authorized_keys lines" >&2; exit 1; }
if grep -v '^$' <<<"$keys" | grep -qv '^from='; then
  echo "every authorized_keys line must start with a from= restriction" >&2
  exit 1
fi

if id "$USERNAME" >/dev/null 2>&1; then
  echo "user ${USERNAME}: exists"
else
  adduser --disabled-password --gecos '' --shell /bin/bash "$USERNAME" >/dev/null
  echo "user ${USERNAME}: created"
fi

passwd -l "$USERNAME" >/dev/null
gpasswd -d "$USERNAME" sudo >/dev/null 2>&1 || true
usermod -aG docker "$USERNAME"

install -d -m 750 -o root -g "$USERNAME" "/home/${USERNAME}/.ssh"
tmp="$(mktemp)"
printf '%s\n' "$keys" >"$tmp"
if ! cmp -s "$tmp" "/home/${USERNAME}/.ssh/authorized_keys"; then
  install -m 640 -o root -g "$USERNAME" "$tmp" "/home/${USERNAME}/.ssh/authorized_keys"
  echo "updated /home/${USERNAME}/.ssh/authorized_keys"
fi
rm -f "$tmp"

sudo_status=0
sudo_out="$(LC_ALL=C sudo -n -l -U "$USERNAME" 2>&1)" || sudo_status=$?
if grep -q 'may run the following' <<<"$sudo_out"; then
  echo "${USERNAME} has sudo rights; refusing to leave it that way" >&2
  exit 1
fi
if ! grep -q 'is not allowed to run sudo' <<<"$sudo_out"; then
  echo "could not confirm ${USERNAME} has no sudo rights (sudo -l exit ${sudo_status}): ${sudo_out}" >&2
  exit 1
fi
id -nG "$USERNAME" | tr ' ' '\n' | grep -qx docker || { echo "${USERNAME} is not in the docker group" >&2; exit 1; }
echo "user ${USERNAME}: no sudo, password locked, in docker group"

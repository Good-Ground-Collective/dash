#!/bin/sh
set -eu

repo=Good-Ground-Collective/dash
install_dir=${BENCH_DAEMON_INSTALL_DIR:-$HOME/.local/bin}
case $install_dir in
  /*) ;;
  *) install_dir=$PWD/$install_dir ;;
esac
signing_key='ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIM9U1uQ8Sca9pnpa8uMd+E/HSSjeEEAXjvGR6CM2/ao3 bench-daemon-release'
signing_namespace=bench-daemon-release

fail() {
  echo "install.sh: $1" >&2
  exit 1
}

refuse_existing_install() {
  if [ -e "$install_dir/bench-daemon" ] || [ -L "$install_dir/bench-daemon" ]; then
    fail "refusing to replace $install_dir/bench-daemon. If this is your installed Dash bench, run its 'bench-daemon update' command. Version pins apply only to fresh installs."
  fi
}

detect_os() {
  case $(uname -s) in
    Darwin) echo darwin ;;
    Linux) echo linux ;;
    *) fail "unsupported operating system $(uname -s); benches run on macOS or Linux" ;;
  esac
}

detect_arch() {
  case $(uname -m) in
    x86_64 | amd64) echo amd64 ;;
    arm64 | aarch64) echo arm64 ;;
    *) fail "unsupported architecture $(uname -m)" ;;
  esac
}

latest_tag() {
  curl -fsSL "https://api.github.com/repos/$repo/releases?per_page=100" |
    grep -o '"tag_name": *"bench-daemon-v[^"]*"' |
    head -n 1 |
    sed 's/.*"\(bench-daemon-v[^"]*\)"/\1/'
}

verify_signature() {
  dir=$1
  command -v ssh-keygen >/dev/null 2>&1 || fail "ssh-keygen is required to verify the release signature"
  printf '%s %s\n' "$signing_namespace" "$signing_key" >"$dir/allowed_signers"
  ssh-keygen -Y verify -f "$dir/allowed_signers" -I "$signing_namespace" -n "$signing_namespace" \
    -s "$dir/checksums.txt.sig" <"$dir/checksums.txt" >/dev/null 2>&1 ||
    fail "the signature on checksums.txt does not verify against the pinned release signing key"
}

verify_release_header() {
  dir=$1
  tag=$2
  first=$(head -n 1 "$dir/checksums.txt")
  [ "$first" = "# $tag" ] || fail "checksums.txt is for \"$first\", not $tag; refusing a checksums.txt copied from another release"
}

verify_checksum() {
  dir=$1
  asset=$2
  expected=$(grep " $asset\$" "$dir/checksums.txt" | cut -d ' ' -f 1)
  [ -n "$expected" ] || fail "checksums.txt has no entry for $asset"
  if command -v sha256sum >/dev/null 2>&1; then
    actual=$(sha256sum "$dir/$asset" | cut -d ' ' -f 1)
  else
    actual=$(shasum -a 256 "$dir/$asset" | cut -d ' ' -f 1)
  fi
  [ "$expected" = "$actual" ] || fail "checksum mismatch for $asset"
}

main() {
  refuse_existing_install
  os=$(detect_os)
  arch=$(detect_arch)
  asset=bench-daemon-$os-$arch

  tag=${BENCH_DAEMON_VERSION:-$(latest_tag)}
  [ -n "$tag" ] || fail "no bench-daemon release found in $repo"

  mkdir -p "$install_dir"
  workdir=$(mktemp -d "$install_dir/.bench-install.XXXXXXXX")
  trap 'rm -rf "$workdir"' EXIT

  base=https://github.com/$repo/releases/download/$tag
  echo "Downloading $asset from $tag"
  curl -fsSL -o "$workdir/$asset" "$base/$asset"
  curl -fsSL -o "$workdir/checksums.txt" "$base/checksums.txt"
  curl -fsSL -o "$workdir/checksums.txt.sig" "$base/checksums.txt.sig" ||
    fail "release $tag has no checksums.txt.sig, so it cannot be verified"
  verify_signature "$workdir"
  verify_release_header "$workdir" "$tag"
  verify_checksum "$workdir" "$asset"

  chmod 755 "$workdir/$asset"
  mv "$workdir/$asset" "$workdir/bench-daemon"
  # Link into the parent directory so the final basename is created atomically
  # only if absent, even when another installer finishes during the download.
  if ! ln "$workdir/bench-daemon" "$install_dir/"; then
    refuse_existing_install
    fail "could not create $install_dir/bench-daemon with a hard link"
  fi
  echo "Installed $install_dir/bench-daemon"

  case ":$PATH:" in
    *":$install_dir:"*) ;;
    *) echo "Add $install_dir to your PATH to run bench-daemon by name." ;;
  esac

  echo "Next: $install_dir/bench-daemon pair --api-url <url>, then $install_dir/bench-daemon install"
}

main

#!/bin/sh
set -eu

repo=Good-Ground-Collective/dash
install_dir=${BENCH_DAEMON_INSTALL_DIR:-$HOME/.local/bin}

fail() {
  echo "install.sh: $1" >&2
  exit 1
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
  os=$(detect_os)
  arch=$(detect_arch)
  asset=bench-daemon-$os-$arch

  tag=${BENCH_DAEMON_VERSION:-$(latest_tag)}
  [ -n "$tag" ] || fail "no bench-daemon release found in $repo"

  workdir=$(mktemp -d)
  trap 'rm -rf "$workdir"' EXIT

  base=https://github.com/$repo/releases/download/$tag
  echo "Downloading $asset from $tag"
  curl -fsSL -o "$workdir/$asset" "$base/$asset"
  curl -fsSL -o "$workdir/checksums.txt" "$base/checksums.txt"
  verify_checksum "$workdir" "$asset"

  mkdir -p "$install_dir"
  chmod 755 "$workdir/$asset"
  mv "$workdir/$asset" "$install_dir/bench-daemon"
  echo "Installed $install_dir/bench-daemon"

  case ":$PATH:" in
    *":$install_dir:"*) ;;
    *) echo "Add $install_dir to your PATH to run bench-daemon by name." ;;
  esac

  echo "Next: $install_dir/bench-daemon pair --api-url <url>, then $install_dir/bench-daemon install"
}

main

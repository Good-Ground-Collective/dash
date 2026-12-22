#!/usr/bin/env bash
# Tests bin/check-runner-labels against fixture workflow directories.
set -euo pipefail

check="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)/check-runner-labels"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
failures=0

# expect <name> <dir> <exit code> [stderr substring]
expect() {
  local name=$1 dir=$2 want_rc=$3 want_err=${4:-} rc=0 err
  err=$("$check" "$dir" 2>&1 >/dev/null) || rc=$?
  if [[ $rc != "$want_rc" ]]; then
    echo "FAIL: $name: got exit $rc, want exit $want_rc" >&2
    failures=$((failures + 1))
  elif [[ $err != *"$want_err"* ]]; then
    echo "FAIL: $name: stderr lacks '$want_err': $err" >&2
    failures=$((failures + 1))
  else
    echo "ok: $name"
  fi
}

fixture() {
  mkdir -p "$work/$1"
  echo "$work/$1"
}

dir=$(fixture empty)
expect 'empty directory passes' "$dir" 0

dir=$(fixture clean)
cat >"$dir/ios.yml" <<'YAML'
jobs:
  build:
    runs-on: blacksmith-6vcpu-macos-26
YAML
cat >"$dir/ci.yml" <<'YAML'
jobs:
  test:
    runs-on: ubuntu-latest
YAML
expect 'clean ios.yml passes' "$dir" 0

dir=$(fixture wrong-label)
cat >"$dir/ios.yml" <<'YAML'
jobs:
  build:
    runs-on: blacksmith-12vcpu-macos-15
YAML
expect 'wrong label in ios.yml fails' "$dir" 1 "file=$dir/ios.yml,line=3"

dir=$(fixture other-file)
cat >"$dir/ci.yml" <<'YAML'
jobs:
  test:
    runs-on: blacksmith-6vcpu-macos-26
YAML
expect 'Blacksmith label in another file fails' "$dir" 1 "file=$dir/ci.yml,line=3"

dir=$(fixture matrix)
cat >"$dir/ci.yml" <<'YAML'
jobs:
  test:
    strategy:
      matrix:
        os: [ubuntu-latest, blacksmith-4vcpu-ubuntu-2404]
    runs-on: ${{ matrix.os }}
YAML
expect 'label inside a matrix fails' "$dir" 1 "file=$dir/ci.yml,line=5"

matrix_errors=$("$check" "$work/matrix" 2>&1 >/dev/null || true)
count=$(grep -c '^::error' <<<"$matrix_errors" || true)
if [[ $count != 1 ]]; then
  echo "FAIL: matrix reports $count error lines, want 1" >&2
  failures=$((failures + 1))
fi

dir=$(fixture expression)
cat >"$dir/ios.yml" <<'YAML'
jobs:
  build:
    runs-on: ${{ vars.IOS_RUNNER }}
YAML
expect 'expression in ios.yml runs-on fails' "$dir" 1 "file=$dir/ios.yml,line=3"

dir=$(fixture mapping-expression)
cat >"$dir/ios.yml" <<'YAML'
jobs:
  build:
    runs-on:
      group: g
      labels: ${{ vars.IOS_RUNNER }}
YAML
expect 'expression in a mapping runs-on fails' "$dir" 1 "file=$dir/ios.yml,line=5"

dir=$(fixture mixed-case-other-file)
cat >"$dir/ci.yml" <<'YAML'
jobs:
  test:
    runs-on: Blacksmith-6vcpu-macos-26
YAML
expect 'mixed-case Blacksmith label in another file fails' "$dir" 1

dir=$(fixture mixed-case-wrong-label)
cat >"$dir/ios.yml" <<'YAML'
jobs:
  build:
    runs-on: BLACKSMITH-4vcpu-ubuntu-2404
YAML
expect 'mixed-case wrong label in ios.yml fails' "$dir" 1

dir=$(fixture block-expression)
cat >"$dir/ios.yml" <<'YAML'
jobs:
  build:
    runs-on:
      - ${{ vars.RUNNER }}
YAML
expect 'expression in a block runs-on fails' "$dir" 1

dir=$(fixture flow-expression)
cat >"$dir/ios.yml" <<'YAML'
jobs:
  build:
    runs-on: [blacksmith-6vcpu-macos-26, "${{ x }}"]
YAML
expect 'expression in a flow runs-on fails' "$dir" 1

dir=$(fixture block-literal)
cat >"$dir/ios.yml" <<'YAML'
jobs:
  build:
    runs-on:
      - blacksmith-6vcpu-macos-26
    env:
      X: ${{ github.sha }}
YAML
expect 'literal block runs-on passes' "$dir" 0

dir=$(fixture yaml-extension)
cat >"$dir/release.yaml" <<'YAML'
jobs:
  build:
    runs-on: blacksmith-6vcpu-macos-26
YAML
expect 'label in a .yaml file fails' "$dir" 1

expect 'missing directory is a usage error' "$work/does-not-exist" 2

for flag in -h --help; do
  expect "$flag is a usage error" "$flag" 2
done

rc=0
"$check" "$work/empty" extra >/dev/null 2>&1 || rc=$?
if [[ $rc == 2 ]]; then
  echo 'ok: two arguments are a usage error'
else
  echo "FAIL: two arguments: got exit $rc, want exit 2" >&2
  failures=$((failures + 1))
fi

if ((failures)); then
  echo "$failures test(s) failed" >&2
  exit 1
fi

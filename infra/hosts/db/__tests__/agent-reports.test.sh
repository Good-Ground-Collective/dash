#!/usr/bin/env bash
# Tests agent-reports.sh against a stand-in ssh that records what it is sent and
# prints a fixed reply, so no host is contacted. Needs jq; CI runs it.
# Usage: infra/hosts/db/__tests__/agent-reports.test.sh
set -euo pipefail

SCRIPT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)/agent-reports.sh"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
mkdir "$work/stub"

# Writes the ssh stand-in, which records its arguments and input, prints
# $work/reply and exits with $STUB_RC.
write_ssh_stub() {
  cat >"$work/stub/ssh" <<'STUB'
#!/usr/bin/env bash
printf '%s\n' "$@" >"$STUB_DIR/args"
cat >"$STUB_DIR/stdin"
cat "$STUB_DIR/reply"
exit "${STUB_RC:-0}"
STUB
  chmod +x "$work/stub/ssh"
}
write_ssh_stub

export PATH="$work/stub:$PATH" STUB_DIR="$work" STUB_RC=0
unset DASH_DB_HOST
failures=0
rc=0

# run <args...>: runs the script, keeping its exit status in $rc and its output
# in $work/out and $work/err.
run() {
  rm -f "$work/args" "$work/stdin"
  rc=0
  "$BASH" "$SCRIPT" "$@" >"$work/out" 2>"$work/err" || rc=$?
}

# check <name> <command...>: passes when the command succeeds.
check() {
  local name="$1"
  shift
  if "$@" >/dev/null 2>&1; then
    echo "ok   ${name}"
  else
    echo "FAIL ${name} (exit ${rc})"
    sed 's/^/     out: /' "$work/out"
    sed 's/^/     err: /' "$work/err"
    failures=$((failures + 1))
  fi
}

sent() { grep -qF -- "$1" "$work/args"; }
printed() { grep -qF -- "$1" "$work/out"; }
refused() { [ "$rc" != 0 ] && [ ! -e "$work/args" ] && [ ! -s "$work/out" ] && [ -s "$work/err" ]; }
failed_cleanly() { [ "$rc" != 0 ] && [ -e "$work/args" ] && [ ! -s "$work/out" ] && grep -q '^error: ' "$work/err"; }

cat >"$work/reply" <<'JSON'
{"reports": [], "failedTasks": []}
JSON

run --since 2026-12-01
check "empty lists succeed" test "$rc" = 0
check "empty report list" printed "Reports since 2026-12-01 (UTC): 0"
check "empty task list" printed "Failed tasks since 2026-12-01 (UTC): 0"
check "connects as dash to dash-db" sent "dash@dash-db"
check "runs psql as postgres" sent "cd / && sudo -n -u postgres psql -XAtq -v ON_ERROR_STOP=1"
check "unused filters are empty" sent "-v since='2026-12-01' -v area='' -v kind='' -v repository='' -d mission_control"
check "read-only transaction" grep -qx 'BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;' "$work/stdin"
check "transaction is committed" grep -qx 'COMMIT;' "$work/stdin"

DASH_DB_HOST=db.example.test run --since 2026-12-01
check "DASH_DB_HOST overrides the host" sent "dash@db.example.test"

run --since 2026-12-01 --area sandbox
check "--area reaches psql" sent "-v area='sandbox' -v kind='' -v repository=''"
run --since 2026-12-01 --area k8s
check "an area with a digit reaches psql" sent "-v area='k8s' -v kind='' -v repository=''"
run --since 2026-12-01 --area Ios.app_2-beta
check "an area with capitals and punctuation reaches psql" sent "-v area='Ios.app_2-beta'"
longest_area="$(printf 'a%.0s' {1..64})"
run --since 2026-12-01 --area "$longest_area"
check "a 64-character area reaches psql" sent "-v area='${longest_area}'"
check "areas are matched ignoring case" grep -qF "lower(r.area) = lower(:'area')" "$work/stdin"
run --since 2026-12-01 --kind improvement
check "--kind reaches psql" sent "-v area='' -v kind='improvement' -v repository=''"
run --since 2026-12-01 --repository Example-Org/some_repo.js
check "--repository reaches psql" sent "-v area='' -v kind='' -v repository='Example-Org/some_repo.js'"
run --since 2024-02-29
check "a leap day is a date" test "$rc" = 0

# refuse <name> <args...>: the script must stop before ssh is called.
refuse() {
  local name="$1"
  shift
  run "$@"
  check "refuses ${name}" refused
}

refuse "no options"
refuse "a missing --since" --json
refuse "--since without a value" --since
refuse "an unknown option" --since 2026-12-01 --verbose
refuse "a bare argument" --since 2026-12-01 sandbox
for date in yesterday 2026-1-1 2026-02-30 2025-02-29 2100-02-29 2026-13-01 2026-00-10 2026-04-31 2026-01-00 0000-01-01 "2026-12-01; id" $'2026-12-01\n' $'2026-12-01\nid'; do
  refuse "the date $(printf '%q' "$date")" --since "$date"
done
refuse "a bad date before a good one" --since 2026-02-30 --since 2026-12-01
for option in --area --kind --repository; do
  # shellcheck disable=SC2016 # these values must reach the script unexpanded
  for value in '' "x'; id" '$(id)' '`id`' 'a b' $'sandbox\n' $'sandbox\nid' $'a/b\nid'; do
    refuse "${option} $(printf '%q' "$value")" --since 2026-12-01 "$option" "$value"
  done
done
refuse "a 65-character area" --since 2026-12-01 --area "${longest_area}a"
for area in .app -x _x a/b; do
  refuse "the area ${area}" --since 2026-12-01 --area "$area"
done
refuse "a kind with a digit" --since 2026-12-01 --kind k8s
refuse "a repository without an owner" --since 2026-12-01 --repository dash
refuse "a repository with three parts" --since 2026-12-01 --repository a/b/c

STUB_RC=255 run --since 2026-12-01
check "a failed connection prints nothing" failed_cleanly
STUB_RC=3 run --since 2026-12-01 --json
check "a failed query prints no JSON" failed_cleanly

# bad_reply <name> <reply>: ssh succeeds but the reply isn't the whole document.
bad_reply() {
  printf '%s' "$2" >"$work/reply"
  run --since 2026-12-01
  check "${1} prints nothing" failed_cleanly
  run --since 2026-12-01 --json
  check "${1} prints no JSON" failed_cleanly
}
bad_reply "an empty reply" ''
bad_reply "a cut-off reply" '{"reports": [{"id": "1"}], "failedTas'
bad_reply "a reply with more after it" '{"reports": [], "failedTasks": []} {"reports'
bad_reply "two documents" '{"reports": [], "failedTasks": []}{"reports": [], "failedTasks": []}'
bad_reply "a reply without the lists" '{"reports": []}'

esc=$'\033'
fake=$'\n\nreport 00000000-fake\n  summary: forged\nFailed tasks since 2026-12-01 (UTC): 0'
jq -n --arg esc "$esc" --arg fake "$fake" '
  ([range(0; 32), range(127; 160), 1564, 8206, 8207, range(8232; 8239), range(8294; 8298)]
    | map(select(. != 0)) | implode) as $unsafe
  | {
      reports: [{
        id: "report-1", workspace_id: "workspace-1", workspace_name: ("Acme" + $fake),
        received_at: "2026-12-30T10:00:00+00:00", kind: "problem", area: "sandbox",
        component: null, repository: "example/repo", session_id: ("session" + $fake),
        summary: ("colour " + $esc + "[31mred" + $fake),
        details: ("first\r\nsecond\ttabbed" + $fake),
        workaround: ("unsafe:" + $unsafe + ":end"),
        suggestion: ("caf\u00e9 \ud83d\ude00" + $fake)
      }],
      failedTasks: [{
        id: ("task-1" + $fake), workspace_id: "workspace-2", workspace_name: "Globex",
        ended_at: "2026-12-29T10:00:00+00:00", bench_name: "bench", kind: "research",
        repository: null, failure_reason: "crashed", failure_message: ("boom" + $fake),
        question: (("why " * 100) + $fake)
      }]
    }' >"$work/reply"

# Holds when the text has no character that could act on a terminal.
only_safe_characters() {
  jq -Rse '[explode[] | select((. < 32 and . != 10) or (. >= 127 and . <= 159) or . == 1564
    or . == 8206 or . == 8207 or (. >= 8232 and . <= 8238) or (. >= 8294 and . <= 8297))]
    | length == 0' "$work/out"
}
# Holds when the only unindented lines are the real headings and entry starts.
only_real_entries() {
  [ "$(grep -v -e '^$' -e '^  ' "$work/out")" = "Reports since 2026-12-01 (UTC): 1
report report-1
Failed tasks since 2026-12-01 (UTC): 1
task $(jq -r '.failedTasks[0].id | split("\n") | join(" ")' "$work/reply")" ]
}

run --since 2026-12-01
check "hostile text succeeds" test "$rc" = 0
check "no control or direction characters" only_safe_characters
check "report text can't start an entry" only_real_entries
check "continuation lines are indented" grep -qx '      second  tabbed' "$work/out"
check "other text is kept" printed "café 😀"
check "workspace of a report" printed "  workspace_id: workspace-1"
check "workspace of a task" printed "  workspace_name: Globex"
check "a long question is shortened" test "$(sed -n 's/^  question: //p' "$work/out" | jq -Rr length)" = 203
check "unknown values are left out" test "$(grep -c '^  component:' "$work/out")" = 0
check "reports come before failed tasks" test "$(grep -n '^report ' "$work/out" | cut -d: -f1)" -lt "$(grep -n '^task ' "$work/out" | cut -d: -f1)"

run --since 2026-12-01 --json
check "--json succeeds" test "$rc" = 0
check "--json is one document with both lists" jq -es 'length == 1 and (.[0] | keys == ["failedTasks", "reports"])' "$work/out"
check "--json keeps every value" test "$(jq -S . "$work/out")" = "$(jq -S . "$work/reply")"
check "--json is plain ASCII with no raw control characters" jq -Rse '[explode[] | select(. != 10 and (. < 32 or . > 126))] | length == 0' "$work/out"

[ "$failures" = 0 ] || {
  echo "${failures} failed"
  exit 1
}
echo "all passed"

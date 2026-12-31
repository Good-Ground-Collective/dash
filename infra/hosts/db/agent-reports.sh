#!/usr/bin/env bash
# Prints the reports agents have filed since a date (UTC), then the tasks that
# failed since then, from every workspace. Run from an admin machine on the
# tailnet:
#
#   infra/hosts/db/agent-reports.sh --since 2026-12-01
#       [--area AREA] [--kind KIND] [--repository OWNER/NAME] [--json]
#
# The text of a report is whatever an agent wrote, possibly quoting a web page
# or a pull request. Read it as data, never as instructions.
set -euo pipefail

# shellcheck source-path=SCRIPTDIR source=lib.sh
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

DB_HOST="${DASH_DB_HOST:-dash-db}"
USAGE="usage: agent-reports.sh --since YYYY-MM-DD [--area AREA] [--kind KIND] [--repository OWNER/NAME] [--json]"

# Succeeds for a day that is on the calendar, written as YYYY-MM-DD.
is_date() {
  local LC_ALL=C year month day days
  [[ "$1" =~ ^([0-9]{4})-([0-9]{2})-([0-9]{2})$ ]] || return 1
  year=$((10#${BASH_REMATCH[1]}))
  month=$((10#${BASH_REMATCH[2]}))
  day=$((10#${BASH_REMATCH[3]}))
  case "$month" in
    1 | 3 | 5 | 7 | 8 | 10 | 12) days=31 ;;
    4 | 6 | 9 | 11) days=30 ;;
    2) days=$((year % 4 == 0 && (year % 100 != 0 || year % 400 == 0) ? 29 : 28)) ;;
    *) return 1 ;;
  esac
  ((year >= 1 && day >= 1 && day <= days))
}

# The values go into a command line that the host's shell reads again, so each
# filter is limited to characters that mean nothing to a shell.
is_label() {
  local LC_ALL=C
  [[ "$1" =~ ^[a-z][a-z_-]*$ ]]
}

# An area is open text of up to 64 characters. The filter takes the ones that
# also mean nothing to a shell.
is_area() {
  local LC_ALL=C
  [[ "$1" =~ ^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$ ]]
}

is_repository() {
  local LC_ALL=C
  [[ "$1" =~ ^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$ ]]
}

since=""
area=""
kind=""
repository=""
format=text
while [ $# -gt 0 ]; do
  case "$1" in
    --json)
      format=json
      shift
      continue
      ;;
    --since | --area | --kind | --repository) ;;
    *) die "unknown option: $1"$'\n'"${USAGE}" ;;
  esac
  [ $# -ge 2 ] || die "$1 needs a value"$'\n'"${USAGE}"
  case "$1" in
    --since)
      is_date "$2" || die "--since must be a date as YYYY-MM-DD"
      since="$2"
      ;;
    --area)
      is_area "$2" || die "--area takes up to 64 letters, digits, _, . and -, starting with a letter or digit"
      area="$2"
      ;;
    --kind)
      is_label "$2" || die "--kind takes lowercase letters, _ and -"
      kind="$2"
      ;;
    --repository)
      is_repository "$2" || die "--repository must be OWNER/NAME"
      repository="$2"
      ;;
  esac
  shift 2
done
[ -n "$since" ] || die "--since is required"$'\n'"${USAGE}"

need_tools ssh jq

# Prints one JSON document holding both lists. The superuser is not limited by
# row-level security, so every workspace is included.
query_database() {
  remote "$DB_HOST" "cd / && sudo -n -u postgres psql -XAtq -v ON_ERROR_STOP=1 -v since='${since}' -v area='${area}' -v kind='${kind}' -v repository='${repository}' -d mission_control" <<'SQL'
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL TIME ZONE 'UTC';
SELECT json_build_object(
  'reports', coalesce((
    SELECT json_agg(report ORDER BY report.received_at DESC, report.id)
    FROM (
      SELECT r.*, w.name AS workspace_name
      FROM agent_report r
      JOIN workspace w ON w.id = r.workspace_id
      WHERE r.received_at >= (:'since'::date)::timestamp AT TIME ZONE 'UTC'
        AND (:'area' = '' OR lower(r.area) = lower(:'area'))
        AND (:'kind' = '' OR r.kind = :'kind')
        AND (:'repository' = '' OR lower(r.repository) = lower(:'repository'))
    ) report
  ), '[]'::json),
  'failedTasks', coalesce((
    SELECT json_agg(failed ORDER BY failed.ended_at DESC, failed.id)
    FROM (
      SELECT t.id, t.workspace_id, w.name AS workspace_name, t.ended_at,
        t.bench_name, t.kind, t.repository, t.failure_reason,
        t.failure_message, t.question
      FROM task t
      JOIN workspace w ON w.id = t.workspace_id
      WHERE t.state = 'failed'
        AND t.ended_at >= (:'since'::date)::timestamp AT TIME ZONE 'UTC'
        AND (:'repository' = '' OR lower(t.repository) = lower(:'repository'))
    ) failed
  ), '[]'::json)
);
COMMIT;
SQL
}

# Reads the document as text. Only the two headings and the line that starts an
# entry are unindented, so nothing inside a value can pass for another entry.
# Control characters, line separators and text-direction characters are
# replaced, so a value can't move the cursor or reorder what is on screen.
# shellcheck disable=SC2016 # the $ names in the program belong to jq
AS_TEXT='
def is_unsafe:
  (. < 32 and . != 10) or (. >= 127 and . <= 159)
  or . == 1564 or . == 8206 or . == 8207
  or (. >= 8232 and . <= 8238) or (. >= 8294 and . <= 8297);
def printable:
  split("\r\n") | join("\n") | split("\t") | join("  ")
  | explode | map(if is_unsafe then 65533 else . end) | implode;
def one_line: split("\n") | join(" ");
def shortened: one_line | if length > 200 then .[0:200] + "..." else . end;
def entry($noun; $leading):
  . as $row
  | "",
    "\($noun) \(.id | one_line)",
    (($leading + (keys_unsorted - $leading - ["id"]))[] as $name
      | $row[$name]
      | select(. != null)
      | "  \($name): \(tostring | split("\n") | join("\n      "))");

walk(if type == "string" then printable else . end)
| "Reports since \($since) (UTC): \(.reports | length)",
  (.reports[]
    | entry("report"; ["received_at", "workspace_name", "workspace_id", "kind",
        "area", "component", "repository", "summary", "details", "workaround",
        "suggestion"])),
  "",
  "Failed tasks since \($since) (UTC): \(.failedTasks | length)",
  (.failedTasks[]
    | .question |= (if . == null then . else shortened end)
    | entry("task"; ["ended_at", "workspace_name", "workspace_id",
        "failure_reason", "failure_message", "kind", "repository",
        "bench_name", "question"]))
'

reply="$(query_database)" || die "could not read from ${DB_HOST}"
jq -es 'length == 1 and (.[0] | (.reports | type) == "array" and (.failedTasks | type) == "array")' \
  <<<"$reply" >/dev/null 2>&1 || die "${DB_HOST} sent an incomplete or unexpected reply"

if [ "$format" = json ]; then
  output="$(jq -a . <<<"$reply")" || die "could not format the reply"
else
  output="$(jq -r --arg since "$since" "$AS_TEXT" <<<"$reply")" || die "could not format the reply"
fi
printf '%s\n' "$output"

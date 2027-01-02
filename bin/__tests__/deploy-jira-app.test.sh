#!/usr/bin/env bash
# Tests when bin/deploy-jira-app deploys, against a stub forge.
# Usage: bin/__tests__/deploy-jira-app.test.sh
set -euo pipefail

bin="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
app="$(cd "$bin/../apps/jira-app" && pwd)"
stub=$(mktemp -d)
trap 'rm -rf "$stub"' EXIT
failures=0

cat >"$stub/forge" <<'STUB'
#!/usr/bin/env bash
echo "$(pwd): forge $*" >>"$FORGE_CALLS"
case $1 in
  lint)
    echo "$LINT_OUTPUT"
    exit "$LINT_STATUS"
    ;;
  deploy) exit "$DEPLOY_STATUS" ;;
esac
STUB
chmod +x "$stub/forge"

settings="$app: forge settings set usage-analytics false"
lint="$app: forge lint --non-interactive -e production"
deploy="$app: forge deploy --non-interactive -e production"
stopped="$settings"$'\n'"$lint"
deployed="$stopped"$'\n'"$deploy"

# expect <name> <lint status> <lint output> <deploy status> <exit code> <forge calls> <output substring>
expect() {
  local name=$1 want_rc=$5 want_calls=$6 want_out=$7 out calls rc=0
  : >"$stub/calls"
  out=$(PATH="$stub:$PATH" FORGE_CALLS="$stub/calls" LINT_STATUS=$2 LINT_OUTPUT=$3 DEPLOY_STATUS=$4 \
    "$bin/deploy-jira-app" 2>&1) || rc=$?
  calls=$(<"$stub/calls")
  if [[ $rc == "$want_rc" && $calls == "$want_calls" && $out == *"$want_out"* ]]; then
    echo "ok: $name"
  else
    echo "FAIL: $name: got exit $rc, want $want_rc; calls:" >&2
    printf '%s\noutput:\n%s\n' "$calls" "$out" >&2
    failures=$((failures + 1))
  fi
}

expect 'clean lint deploys' 0 'No issues found.' 0 0 "$deployed" 'No issues found.'
expect 'lint asking for approval stops before the deploy' 1 'MAJOR_VERSION_RULE' 0 1 "$stopped" \
  '::error title=Jira app not deployed::forge lint failed'
expect 'lint check that could not run stops before the deploy' 0 \
  'Could not perform some linting actions for ServerSideLinter due to unhandled error' 0 1 "$stopped" \
  '::error title=Jira app not deployed::A forge lint check could not run'
expect 'failed deploy fails the script' 0 'No issues found.' 1 1 "$deployed" 'No issues found.'

if ((failures)); then
  echo "$failures test(s) failed" >&2
  exit 1
fi

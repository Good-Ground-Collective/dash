/** The executables the launcher sandbox puts on `PATH` in place of `dash-hooks`, `sleep` and `npm`. */
export class LauncherStubs {
  /** A `dash-hooks` that records its arguments and path, and as `mcp` copies its stdin to its stdout until its input closes or it gets SIGTERM. */
  static readonly DASH_HOOKS = `#!/bin/sh
printf '%s\\n' "$*" >> "$STUB_RECORD"
printf '%s\\n' "$0" >> "$STUB_RECORD.invoked"
if [ "$1" = mcp ]; then
  exec 3<&0
  cat <&3 &
  reader=$!
  trap 'printf "%s\\n" TERM >> "$STUB_RECORD.signals"; kill "$reader"; exit 0' TERM
  printf '%s %s\\n' "$$" "$PPID" > "$STUB_RECORD.server"
  wait "$reader"
fi
`;

  /** A `sleep` that records two process IDs: its own, so a test can tell whether a sleep was left behind, and its parent's, the launcher that is waiting, which `waitForLauncherWaiting` counts. */
  static readonly SLEEP = `#!/bin/sh
printf '%s %s\\n' "$$" "$PPID" >> "$STUB_RECORD.sleeps"
exec /bin/sleep "$@"
`;

  /** An `npm install` that records its call and leaves a stub `dash-hooks` and package manifest in its `--prefix`, ending as `STUB_NPM_MODE` says. With `STUB_NPM_READS_STDIN` set it first reads all of its stdin, as a careless install would. */
  static readonly NPM = `#!/bin/sh
printf 'npm %s\\n' "$*" >> "$STUB_RECORD"
[ -n "$STUB_NPM_READS_STDIN" ] && cat > /dev/null
while [ $# -gt 0 ]; do
  [ "$1" = --prefix ] && prefix=$2
  shift
done
mkdir -p "$prefix/node_modules/.bin"
cp "$STUB_DASH_HOOKS" "$prefix/node_modules/.bin/dash-hooks"
case "\${STUB_NPM_MODE:-success}" in
  fail) echo 'npm error the registry could not be reached' >&2; exit 1 ;;
  partial) exit 0 ;;
  kill) kill -9 "$PPID"; exit 137 ;;
  holdfail) while [ ! -e "$STUB_RELEASE" ]; do /bin/sleep 0.05; done; echo 'npm error the registry could not be reached' >&2; exit 1 ;;
  hold) while [ ! -e "$STUB_RELEASE" ]; do /bin/sleep 0.05; done ;;
esac
package="$prefix/node_modules/@good-ground-collective/dash-hooks"
mkdir -p "$package"
printf '{"name":"@good-ground-collective/dash-hooks","version":"%s"}' "$STUB_NPM_VERSION" > "$package/package.json"
echo "npm finished installing into $prefix"
`;
}

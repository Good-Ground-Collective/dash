# shellcheck shell=sh
# active_install CURRENT DATA [PLUGIN_ROOT]: prints the folder of the install in use. The data folder's own installs come first; an install shipped inside the plugin's folder, as in a sandbox image, is used when there is none.
active_install() {
  if [ -d "$1/node_modules" ]; then
    (cd "$1" && pwd -P)
  elif [ -d "$2/node_modules" ]; then
    printf '%s\n' "$2"
  elif [ -n "${3:-}" ] && [ -d "$3/node_modules" ]; then
    printf '%s\n' "$3"
  fi
}

# satisfies_pin PLUGIN_ROOT INSTALL_DIR: succeeds when the dash-hooks in INSTALL_DIR is inside the caret range pinned by PLUGIN_ROOT/package.json, or when that pin is not a caret range.
satisfies_pin() {
  node -e '
    const fs = require("fs");
    const [root, dir] = process.argv.slice(1);
    const name = "@good-ground-collective/dash-hooks";
    const range = JSON.parse(fs.readFileSync(root + "/package.json", "utf8")).dependencies[name];
    const caret = /^\^(\d+)\.(\d+)\.(\d+)$/.exec(range);
    if (!caret) process.exit(0);
    const installed = JSON.parse(fs.readFileSync(dir + "/node_modules/" + name + "/package.json", "utf8")).version;
    const found = /^(\d+)\.(\d+)\.(\d+)/.exec(installed);
    if (!found) process.exit(1);
    const [want, have] = [caret, found].map((m) => m.slice(1).map(Number));
    const sameMajor = have[0] === want[0];
    const atLeast = have[1] > want[1] || (have[1] === want[1] && have[2] >= want[2]);
    process.exit(sameMajor && atLeast ? 0 : 1);
  ' "$1" "$2" 2>/dev/null </dev/null
}

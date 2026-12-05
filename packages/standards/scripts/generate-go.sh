#!/usr/bin/env bash
# Generates go/<kind>_v<major>.go from every schemas/<kind>.v<major>.json, replacing
# what was there. Usage: packages/standards/scripts/generate-go.sh
set -euo pipefail

generator=github.com/atombender/go-jsonschema@v0.24.1
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
out="$root/go"

# Remove every generated file first, so a schema that was deleted takes its Go file with it.
for file in "$out"/*.go; do
  [[ -e $file ]] || continue
  if head -n 1 "$file" | grep -q '^// Code generated .* DO NOT EDIT\.$'; then
    rm "$file"
  fi
done

for schema in "$root"/schemas/*.json; do
  name=$(basename "$schema" .json)
  # example.ping.v1 -> ExamplePingV1
  type=""
  IFS='._-' read -r -a parts <<<"$name"
  for part in "${parts[@]}"; do
    type+="$(tr '[:lower:]' '[:upper:]' <<<"${part:0:1}")${part:1}"
  done
  # The schemas have no $id, so the generator keys them by the empty ID.
  go run "$generator" \
    --package standards \
    --tags json \
    --capitalization ID \
    --schema-root-type "=$type" \
    --output "$out/${name//./_}.go" \
    "$schema"
done

# go-jsonschema checks the bounds of object fields but not of a string array's items, so the
# label bounds of agent.answer `selected` (minLength 1, maxLength 200) are added here. The
# anchor is the generated maxItems check; a generator upgrade that moves it fails the build.
answer="$out/agent_answer_v1.go"
anchor='return fmt.Errorf("field %s length: must be <= %d", "selected", 4)'
grep -qF "$anchor" "$answer" || {
  echo "generate-go.sh: anchor for the selected item bounds not found in $answer" >&2
  exit 1
}
perl -0pi -e '
  s/(\tif len\(plain\.Selected\) > 4 \{\n[^\n]*\n\t\}\n)/$1\tfor _, label := range plain.Selected {\n\t\tif n := utf8.RuneCountInString(label); n < 1 {\n\t\t\treturn fmt.Errorf("field %s item length: must be >= %d", "selected", 1)\n\t\t} else if n > 200 {\n\t\t\treturn fmt.Errorf("field %s item length: must be <= %d", "selected", 200)\n\t\t}\n\t}\n/ or die "selected item bounds not inserted\n";
' "$answer"

# Likewise it does not check the items of agent.artifact `addresses`, each of which is an envelope
# `id`, so every item is checked against the UUID pattern it emits for `artifactId`. The anchor is
# the generated maxItems check.
artifact="$out/agent_artifact_v1.go"
anchor='return fmt.Errorf("field %s length: must be <= %d", "addresses", 50)'
grep -qF "$anchor" "$artifact" || {
  echo "generate-go.sh: anchor for the addresses item pattern not found in $artifact" >&2
  exit 1
}
perl -0pi -e '
  s/(\tif len\(plain\.Addresses\) > 50 \{\n[^\n]*\n\t\}\n)(.*?\tif matched, _ := regexp\.MatchString\((`[^`]*`), string\(plain\.ArtifactID\)\))/$1\tfor _, address := range plain.Addresses {\n\t\tif matched, _ := regexp.MatchString($3, address); !matched {\n\t\t\treturn fmt.Errorf("field %s item pattern match: must match %s", "addresses", $3)\n\t\t}\n\t}\n$2/s or die "addresses item pattern not inserted\n";
' "$artifact"

(cd "$out" && gofmt -w .)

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

scratch="$(mktemp -d)"
trap 'rm -rf "$scratch"' EXIT

for schema in "$root"/schemas/*.json; do
  name=$(basename "$schema" .json)
  # example.ping.v1 -> ExamplePingV1
  type=""
  IFS='._-' read -r -a parts <<<"$name"
  for part in "${parts[@]}"; do
    type+="$(tr '[:lower:]' '[:upper:]' <<<"${part:0:1}")${part:1}"
  done
  # go-jsonschema reads `anyOf: [string, null]` as an untyped interface{} and checks nothing, so
  # each nullable string is handed to it as `type: ["string", "null"]` instead, which it reads
  # as *string. The bounds are added below.
  jq 'walk(
    if type == "object" and (.anyOf | type) == "array" and (.anyOf | length) == 2
      and ((.anyOf | map(.type) | sort) == ["null", "string"])
    then del(.anyOf) + (.anyOf | map(select(.type == "string")) | first) + {type: ["string", "null"]}
    else . end
  )' "$schema" >"$scratch/$name.json"
  # The schemas have no $id, so the generator keys them by the empty ID.
  go run "$generator" \
    --package standards \
    --tags json \
    --capitalization ID \
    --schema-root-type "=$type" \
    --output "$out/${name//./_}.go" \
    "$scratch/$name.json"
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

# go-jsonschema applies the bound of the outer `cycles` array to each cycle too, so a cycle of
# 51 to 200 ids, which the schema allows, would be refused. Each cycle is checked against its own
# bound of 200.
status="$out/mission_status_v1.go"
anchor='if len(plain.Cycles[i1]) > 50 {'
grep -qF "$anchor" "$status" || {
  echo "generate-go.sh: anchor for the cycle bound not found in $status" >&2
  exit 1
}
perl -0pi -e '
  s/(\tif len\(plain\.Cycles\[i1\]\) > )50( \{\n[^\n]*fmt\.Sprintf\("cycles\[%d\]", i1\), )50\)/${1}200${2}200)/ or die "cycle bound not replaced\n";
' "$status"

# Nor does it check the items of mission.status `warnings` (at most 500 characters) or of each
# cycle in `cycles` (1 to 64 characters, a ticket id). Both are checked after the maxItems check
# of `warnings`, which is the anchor; the closed `next` enum is checked by its own decoder.
anchor='return fmt.Errorf("field %s length: must be <= %d", "warnings", 50)'
grep -qF "$anchor" "$status" || {
  echo "generate-go.sh: anchor for the warnings and cycles item bounds not found in $status" >&2
  exit 1
}
perl -0pi -e '
  s/(\tif len\(plain\.Warnings\) > 50 \{\n[^\n]*\n\t\}\n)/$1\tfor _, warning := range plain.Warnings {\n\t\tif utf8.RuneCountInString(warning) > 500 {\n\t\t\treturn fmt.Errorf("field %s item length: must be <= %d", "warnings", 500)\n\t\t}\n\t}\n\tfor _, cycle := range plain.Cycles {\n\t\tfor _, id := range cycle {\n\t\t\tif n := utf8.RuneCountInString(id); n < 1 {\n\t\t\t\treturn fmt.Errorf("field %s item length: must be >= %d", "cycles", 1)\n\t\t\t} else if n > 64 {\n\t\t\t\treturn fmt.Errorf("field %s item length: must be <= %d", "cycles", 64)\n\t\t\t}\n\t\t}\n\t}\n/ or die "warnings and cycles item bounds not inserted\n";
' "$status"

# The nullable strings carry the bounds of their ticket id or text, which go-jsonschema does not
# check on a pointer. The anchors are the assignments that end the two generated decoders.
for check in \
  'MissionStatusV1PayloadStatus|EpicInFlight|epicInFlight|1|64' \
  'MissionStatusV1PayloadStatusCrossEpicEdgesElem|BlockerEpic|blockerEpic|1|64' \
  'MissionStatusV1PayloadStatusCrossEpicEdgesElem|Justification|justification|0|1000'; do
  IFS='|' read -r struct field wire min max <<<"$check"
  anchor="	*j = $struct(plain)"
  grep -qxF "$anchor" "$status" || {
    echo "generate-go.sh: anchor for the $wire bounds not found in $status" >&2
    exit 1
  }
  bounds="	if plain.$field != nil {
		n := utf8.RuneCountInString(string(*plain.$field))
		if n < $min {
			return fmt.Errorf(\"field %s length: must be >= %d\", \"$wire\", $min)
		}
		if n > $max {
			return fmt.Errorf(\"field %s length: must be <= %d\", \"$wire\", $max)
		}
	}"
  BOUNDS="$bounds" ANCHOR="$anchor" perl -0pi -e '
    my ($bounds, $anchor) = ($ENV{BOUNDS}, $ENV{ANCHOR});
    s/\Q$anchor\E\n/$bounds\n$anchor\n/ or die "bounds not inserted\n";
  ' "$status"
done

(cd "$out" && gofmt -w .)

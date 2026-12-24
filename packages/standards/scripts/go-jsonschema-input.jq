def nullable($kind):
  type == "object" and (.anyOf | type) == "array" and (.anyOf | length) == 2
    and ((.anyOf | map(.type) | sort) == (["null", $kind] | sort));

def branch($kind): del(.anyOf) + (.anyOf | map(select(.type == $kind)) | first);

# The schema as go-jsonschema is given it, working around two shapes it mishandles.
#
# It reads `anyOf: [string, null]` as an untyped interface{} and checks nothing, so each
# nullable string is handed to it as `type: ["string", "null"]` instead, which it reads as
# *string. checkStrict enforces the bounds of those strings.
#
# For an `anyOf: [object, null]` inside another one, it refers to a type it never declares. An
# optional property of that shape is handed to it as the object alone, which it reads as a
# pointer that an explicit null leaves nil. strictness.jq names the structs to match.
def generatorInput:
  walk(
    if nullable("string") then branch("string") + {type: ["string", "null"]}
    elif nullable("object") then .anyOf |= map(
      if .type == "object" and has("properties") then
        (.required // []) as $required
        | .properties |= with_entries(.key as $name
          | if (.value | nullable("object")) and ($required | index($name) | not)
            then .value |= branch("object") else . end)
      else . end)
    else . end
  );

generatorInput

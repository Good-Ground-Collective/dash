def understood: [
  "$schema", "description", "examples", "default", "format", "const", "enum", "type",
  "properties", "required", "items", "minItems", "maxItems", "minLength", "maxLength",
  "minimum", "maximum", "pattern", "propertyNames", "not", "additionalProperties",
  "maxProperties"
];

# The schema a nullable `anyOf: [schema, null]` wraps, or the schema itself.
def unwrapped:
  if has("anyOf") then .anyOf | map(select(.type != "null")) | first else . end;

def rules($path):
  if has("anyOf") then
    (.anyOf | map(select(.type == "null"))) as $nulls
    | (.anyOf | map(select(.type != "null"))) as $others
    | if ((keys - ["anyOf", "description", "examples", "default"]) | length) > 0
        or ($nulls | length) != 1 or ($others | length) != 1
      then error("\($path): only anyOf of one schema and null is understood")
      else ($others[0] | rules($path)) + {nullable: true}
      end
  else
    if ((keys - understood) | length) > 0
    then error("\($path): keywords not understood: \(keys - understood | join(", "))")
    else . end
    | . as $schema
    | (if (.type | type) == "array" then
         if (.type | length) == 2 and (.type | index("null")) != null then {nullable: true}
         else error("\($path): type \(.type) is not understood") end
       else {} end)
    + (if (.properties | type) == "object" then
         {properties: (.properties | with_entries(.key as $name | .value |= rules("\($path).\($name)")))}
       else {} end)
    + (if (.items | type) == "object" then {items: (.items | rules("\($path)[]"))}
       elif has("items") then error("\($path): items must be one schema")
       else {} end)
    + (if has("propertyNames") then
         if (.propertyNames | keys) == ["not"] and (.propertyNames.not | keys) == ["enum"]
           and (.propertyNames.not.enum | type) == "array"
           and (.propertyNames.not.enum | all(type == "string"))
         then {forbidden: .propertyNames.not.enum}
         elif ((.propertyNames | keys) - ["type", "minLength", "maxLength", "pattern"] | length) == 0
           and .propertyNames.type == "string"
         then {keys: (.propertyNames | rules("\($path){name}"))}
         else error("\($path): only propertyNames of the form {not: {enum: [names]}} or string bounds is understood")
         end
       else {} end)
    + (if (.additionalProperties | type) == "object" then
         {values: (.additionalProperties | rules("\($path){value}"))}
       elif has("additionalProperties") then error("\($path): additionalProperties must be one schema")
       else {} end)
    + (if has("not") then
         if (.not | keys) == ["properties", "required"] and (.not.required | type) == "array"
           and (.not.required | all(type == "string"))
           and (.not.properties | to_entries | all(.value == {}))
           and ((.not.properties | keys) == (.not.required | sort))
         then {notTogether: .not.required}
         else error("\($path): only not of the form {required: [names], properties: {name: {}}} is understood")
         end
       else {} end)
    + ({minItems, maxItems, maxProperties, minLength, maxLength, pattern} | with_entries(select(.value != null)))
  end;

# go-jsonschema names a nested struct after its parent and its property, each word of the
# property capitalized, and an array's item after the array with an Elem suffix.
def goName:
  [splits("[^A-Za-z0-9]+") | select(. != "")
   | if ascii_downcase == "id" then "ID" else (.[0:1] | ascii_upcase) + .[1:] end]
  | join("");

# The structs go-jsonschema generates for the schema at $path, named $name, as {name, path}:
# none unless it is an object. A nullable object gets a second struct for the object branch
# of its anyOf, suffixed with that branch's index, which the first decodes through. The
# properties of that object are named after the second struct.
# An optional nullable object inside a nullable object has one struct only, because
# generate-go.sh hands go-jsonschema its object branch alone.
def struct($name; $path):
  if (unwrapped | .type == "object" and (.properties | type) == "object") then
    {name: $name, path: $path},
    (if has("anyOf") then
       {name: "\($name)_\(.anyOf | map(.type != "null") | index(true))", path: $path}
     else empty end)
  else empty end;

# Every struct go-jsonschema generates below the root, as {name, path}: the generated type
# name and the steps from the root rules to its own.
def structs($name; $path):
  (if has("anyOf") and (unwrapped | .type == "object")
   then "\($name)_\(.anyOf | map(.type != "null") | index(true))"
   else $name end) as $parent
  | has("anyOf") as $nullable
  | unwrapped
  | (.required // []) as $required
  | ((.properties // {}) | to_entries[]
      | .key as $key
      | ($parent + ($key | goName)) as $child
      | ($path + [$key]) as $steps
      | (.value
          | if $nullable and ($required | index($key) | not) and (unwrapped | .type == "object")
            then unwrapped else . end
          | struct($child; $steps), structs($child; $steps))),
    (if (.items | type) == "object" then
       ($name + "Elem") as $child
       | ($path + ["[]"]) as $steps
       | (.items | struct($child; $steps), structs($child; $steps))
     else empty end);

{rules: rules("message"), structs: [structs($type; [])]}

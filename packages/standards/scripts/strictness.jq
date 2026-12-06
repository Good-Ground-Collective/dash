def understood: [
  "$schema", "description", "examples", "default", "format", "const", "enum", "type",
  "properties", "required", "items", "minItems", "maxItems", "minLength", "maxLength",
  "minimum", "maximum", "pattern", "propertyNames"
];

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
    + ({minItems, maxItems, minLength, maxLength, pattern} | with_entries(select(.value != null)))
  end;

rules("message")

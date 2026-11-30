const missingKeyMessages = [
  /issue with key '([^']+)' does not exist/giu,
  /value '([^']+)' does not exist for the field 'key'/giu,
];

/** Finds which keys of a search batch Jira's 400 says do not exist. Quoted values outside the batch are ignored. */
export class JiraMissingKeys {
  static among(props: {
    messages: readonly string[];
    keys: readonly string[];
  }): string[] {
    const named = props.messages.flatMap((message) =>
      missingKeyMessages.flatMap((pattern) =>
        [...message.matchAll(pattern)].map(([, key]) => key),
      ),
    );
    return props.keys.filter((key) => named.includes(key));
  }
}

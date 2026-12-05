/** A run of an agent's context text: plain, code, emphasised or a link shown as its text and its address. */
export type ContextInline =
  | { kind: 'text'; text: string }
  | { kind: 'code'; text: string }
  | { kind: 'emphasis'; children: readonly ContextInline[] }
  | { kind: 'strong'; children: readonly ContextInline[] }
  | { kind: 'link'; text: string; url: string };

/** A paragraph or a bullet list of an agent's context. */
export type ContextBlock =
  | { kind: 'paragraph'; children: readonly ContextInline[] }
  | { kind: 'list'; items: readonly (readonly ContextInline[])[] };

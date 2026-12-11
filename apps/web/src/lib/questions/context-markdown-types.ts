/** A run of an agent's text: plain, code, emphasised, a link shown as its text and its address, or a line break. */
export type ContextInline =
  | { kind: 'text'; text: string }
  | { kind: 'code'; text: string }
  | { kind: 'emphasis'; children: readonly ContextInline[] }
  | { kind: 'strong'; children: readonly ContextInline[] }
  | { kind: 'link'; text: string; url: string }
  | { kind: 'break' };

/** A paragraph, a bullet list or a numbered list of an agent's text. */
export type ContextBlock =
  | { kind: 'paragraph'; children: readonly ContextInline[] }
  | { kind: 'list'; items: readonly (readonly ContextInline[])[] }
  | {
      kind: 'numbered-list';
      start: number;
      items: readonly (readonly ContextInline[])[];
    };

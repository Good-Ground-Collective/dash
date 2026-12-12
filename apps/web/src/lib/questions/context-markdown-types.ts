/** A run of an agent's text: plain, code, emphasised, a link shown as its text and its address, or a line break. */
export type ContextInline =
  | { kind: 'text'; text: string }
  | { kind: 'code'; text: string }
  | { kind: 'emphasis'; children: readonly ContextInline[] }
  | { kind: 'strong'; children: readonly ContextInline[] }
  | { kind: 'link'; text: string; url: string }
  | { kind: 'break' };

/** One item of a task list: its box, ticked or not, and its text. */
export interface ContextTask {
  checked: boolean;
  children: readonly ContextInline[];
}

/** A paragraph, heading, bullet, numbered or task list, or fenced code block of an agent's text. */
export type ContextBlock =
  | { kind: 'paragraph'; children: readonly ContextInline[] }
  | { kind: 'heading'; level: number; children: readonly ContextInline[] }
  | { kind: 'code-block'; text: string }
  | { kind: 'task-list'; items: readonly ContextTask[] }
  | { kind: 'list'; items: readonly (readonly ContextInline[])[] }
  | {
      kind: 'numbered-list';
      start: number;
      items: readonly (readonly ContextInline[])[];
    };

/** Jira documents with an “LLM Context” expand, as flight-rules writes them. */
export class LlmContextDocuments {
  static context(...texts: string[]) {
    return {
      type: 'expand',
      attrs: { title: 'LLM Context' },
      content: [
        {
          type: 'codeBlock',
          attrs: { language: 'yaml' },
          content: texts.map((text) => ({ type: 'text', text })),
        },
      ],
    };
  }

  static document(...content: object[]) {
    return { type: 'doc', version: 1, content };
  }

  static paragraph(text: string) {
    return { type: 'paragraph', content: [{ type: 'text', text }] };
  }

  static marked(value: string) {
    return LlmContextDocuments.document(
      LlmContextDocuments.paragraph('Something is wrong.'),
      LlmContextDocuments.context(`sandbox: ${value}`),
    );
  }
}

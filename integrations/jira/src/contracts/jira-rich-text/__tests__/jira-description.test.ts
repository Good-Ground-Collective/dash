import { describe, expect, it } from 'vitest';

import { LlmContextDocuments } from '#src/__tests__/support/llm-context-documents.ts';
import { jiraDescriptionSchema } from '#src/contracts/jira-rich-text/jira-description.ts';

const { context, document, paragraph } = LlmContextDocuments;

class Panels {
  /** `levels` panels, one inside the other. */
  static nested(levels: number): object {
    return Array.from({ length: levels }).reduce<object>(
      (inner) => ({ type: 'panel', content: [inner] }),
      paragraph('Deep'),
    );
  }
}

describe('jiraDescriptionSchema', () => {
  it('reads a document and its mark', () => {
    const sent = document(context('sandbox: host'));

    expect(jiraDescriptionSchema.parse(sent)).toMatchObject({
      document: { type: 'doc' },
      sandbox: 'host',
    });
  });

  it.each([
    ['a string', 'Plain text'],
    ['a number for a mention’s id', document({ attrs: { id: 7 } })],
    ['a null text', document({ type: 'text', text: null })],
    ['nesting that would overflow the stack', document(Panels.nested(20_000))],
  ])('reads %s as no description', (_, sent) => {
    expect(jiraDescriptionSchema.parse(sent)).toEqual({
      document: null,
      sandbox: null,
    });
  });

  it('keeps the mark of a description it otherwise can’t read', () => {
    const sent = document(Panels.nested(20_000), context('sandbox: host'));

    expect(jiraDescriptionSchema.parse(sent)).toEqual({
      document: null,
      sandbox: 'host',
    });
  });
});

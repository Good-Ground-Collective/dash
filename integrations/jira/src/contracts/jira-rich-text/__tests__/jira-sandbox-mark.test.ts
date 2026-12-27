import { describe, expect, it, vi } from 'vitest';

import { LlmContextDocuments } from '#src/__tests__/support/llm-context-documents.ts';
import { jiraDescriptionSchema } from '#src/contracts/jira-rich-text/jira-description.ts';

const { context, document, marked, paragraph } = LlmContextDocuments;

const markSchema = jiraDescriptionSchema.transform(({ sandbox }) => sandbox);

describe('JiraSandboxMark', () => {
  it.each(['host', 'container'] as const)('reads %s', (mark) => {
    expect(markSchema.parse(marked(mark))).toBe(mark);
  });

  it('reads a code block split over several text nodes, with no language', () => {
    const expand = context('repository: acme/app\nsand', 'box: host');

    expect(
      markSchema.parse(
        document({
          ...expand,
          content: [{ ...expand.content[0], attrs: undefined }],
        }),
      ),
    ).toBe('host');
  });

  it('reads a block of 4,096 characters after a long description', () => {
    const yaml = 'sandbox: host\n#'.padEnd(4096, 'x');

    expect(
      markSchema.parse(document(paragraph('x'.repeat(25_000)), context(yaml))),
    ).toBe('host');
  });

  it('reads the mark past nodes Dash can’t read elsewhere in the document', () => {
    expect(
      markSchema.parse(
        document(
          { type: 'mention', attrs: { id: 7 } },
          { type: 'text', text: null },
          context('sandbox: host'),
        ),
      ),
    ).toBe('host');
  });
});

describe('JiraSandboxMark documents with no mark', () => {
  it.each([
    ['no description', null],
    ['a string description', 'sandbox: host'],
    ['a document with no expand', document(paragraph('sandbox: host'))],
    [
      'an expand with another title',
      document({ ...context('sandbox: host'), attrs: { title: 'Notes' } }),
    ],
    [
      'an expand that isn’t top-level',
      document({ type: 'panel', content: [context('sandbox: host')] }),
    ],
    [
      'a code block in another language',
      document({
        ...context(),
        content: [
          {
            type: 'codeBlock',
            attrs: { language: 'json' },
            content: [{ type: 'text', text: 'sandbox: host' }],
          },
        ],
      }),
    ],
    ['another case', marked('Host')],
    ['a boolean', marked('true')],
    ['a list', marked('[host]')],
    ['malformed yaml', marked('"host')],
    ['deep nesting', marked('['.repeat(3_000))],
    [
      'a block longer than 4,096 characters',
      document(context('sandbox: host\n#'.padEnd(4097, 'x'))),
    ],
  ])('reads %s as unmarked', (_, description) => {
    expect(markSchema.parse(description)).toBeNull();
  });

  it('writes nothing to the log for a tag or a collection key it can’t resolve', () => {
    const warned = vi.spyOn(process, 'emitWarning');

    expect(markSchema.parse(marked('!made-up secret'))).toBeNull();
    expect(
      markSchema.parse(
        document(context('? [secret]\n: 1\nsandbox: !made-up host')),
      ),
    ).toBe('host');
    expect(warned).not.toHaveBeenCalled();
    warned.mockRestore();
  });
});

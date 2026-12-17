import { describe, expect, it } from 'vitest';

import { ToolReplies } from '#src/services/tool-server/tool-replies.js';

describe('ToolReplies', () => {
  it('returns the output and its text together', () => {
    expect(
      ToolReplies.ok({ text: 'Done.', output: { status: 'open' } }),
    ).toEqual({
      content: [{ type: 'text', text: 'Done.' }],
      structuredContent: { status: 'open' },
    });
  });

  it('marks a failure as an error with no output', () => {
    expect(ToolReplies.failure('It broke.')).toEqual({
      content: [{ type: 'text', text: 'It broke.' }],
      isError: true,
    });
  });

  it('lists one problem to a line, and names the whole call when a problem has no path', () => {
    expect(
      ToolReplies.refusal({
        tool: 'ask_human',
        problems: [
          { path: 'questions.0.header', message: 'Too long.' },
          { path: '', message: 'Expected an object.' },
        ],
      }),
    ).toEqual({
      content: [
        {
          type: 'text',
          text: [
            'ask_human was not run, so nothing was changed. Fix every problem below, then call it again.',
            '- questions.0.header: Too long.',
            '- (whole call): Expected an object.',
          ].join('\n'),
        },
      ],
      isError: true,
    });
  });
});

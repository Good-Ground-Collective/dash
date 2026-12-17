import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ToolServerScratch } from '#src/__tests__/support/tool-server-scratch/tool-server-scratch.js';
import { UnreadableAnswerError } from '#src/errors.js';
import { ToolCallGuard } from '#src/services/tool-server/tool-call-guard.js';
import { ToolReplies } from '#src/services/tool-server/tool-replies.js';
import { UnknownSessionError } from '#src/services/tool-server/tool-server-errors.js';

let scratch: ToolServerScratch;
let guard: ToolCallGuard;

beforeEach(() => {
  scratch = new ToolServerScratch();
  guard = new ToolCallGuard({ log: scratch.log });
});

afterEach(async () => {
  await scratch.remove();
});

describe('ToolCallGuard', () => {
  it('returns the reply of a tool that works, and logs nothing', async () => {
    const reply = await guard.run({
      tool: 'ask_human',
      work: async () => ToolReplies.ok({ text: 'Done.', output: { ok: true } }),
    });

    expect(reply).toEqual({
      content: [{ type: 'text', text: 'Done.' }],
      structuredContent: { ok: true },
    });
    expect(await scratch.state.log()).toBe('');
  });

  it.each([
    { cause: new UnknownSessionError() },
    { cause: new UnreadableAnswerError({ file: '/a.json', detail: 'bad' }) },
  ])(
    'tells the agent why when a $cause.name is thrown, and logs it',
    async ({ cause }) => {
      const reply = await guard.run({
        tool: 'get_answer',
        work: () => Promise.reject(cause),
      });

      expect(reply).toEqual(ToolReplies.failure(cause.message));
      expect(await scratch.state.log()).toMatch(
        new RegExp(`get_answer pid=\\d+ ${cause.name}`),
      );
    },
  );

  it('keeps the cause of any other failure out of the reply and in the log', async () => {
    const reply = await guard.run({
      tool: 'ask_human',
      work: () => Promise.reject(new Error('disk full at /private/path')),
    });

    expect(reply).toEqual(
      ToolReplies.failure(
        'ask_human failed. The cause is in hooks.log on this machine.',
      ),
    );
    expect(await scratch.state.log()).toMatch(
      /Error: disk full at \/private\/path/,
    );
  });
});

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { ClaudeBench } from '#src/run/services/chat-settings/__tests__/support/claude-bench.ts';
import { ClaudeChat } from '#src/run/services/chat-settings/__tests__/support/claude-chat.ts';
import { IsolatedClaude } from '#src/run/services/task-run/agent-run-options/__tests__/support/isolated-claude.ts';

const claudePath = IsolatedClaude.installedBinary();
const skipped =
  claudePath === undefined
    ? ` (skipped: no Claude Code binary is installed for ${process.platform}-${process.arch})`
    : '';

/** A 1x1 transparent PNG. */
const image = {
  mediaType: 'image/png' as const,
  data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
};
const expanded = 'Say hello to bob from the greeting command.';

const bench = new ClaudeBench();

beforeAll(async () => {
  if (claudePath !== undefined) {
    await bench.install();
    await bench.addCommand(
      'greet',
      'Say hello to $ARGUMENTS from the greeting command.',
    );
  }
}, 120_000);
afterAll(() => bench.remove());

/** One message to a session of its own, with what the model was sent first for it. */
class SentMessage {
  static async of(text: string, images: (typeof image)[] = []) {
    const before = bench.requests.length;
    const chat = new ClaudeChat({ options: bench.options() });
    try {
      const result = await chat.turn(text, images);
      return {
        result,
        requests: bench.requests.length - before,
        content: JSON.stringify(bench.userContents[before]),
      };
    } finally {
      chat.close();
    }
  }
}

describe.skipIf(claudePath === undefined)(
  `A slash command sent through AsyncChatInputQueue to the real Claude Code${skipped}`,
  () => {
    it('runs a custom command sent alone', async () => {
      const { content } = await SentMessage.of('/greet bob');

      expect(content).toContain(expanded);
    }, 60_000);

    it('runs a custom command sent with an image, which the model gets too', async () => {
      const { content } = await SentMessage.of('/greet bob', [image]);

      expect(content).toContain(expanded);
      expect(content).toContain(image.data);
    }, 60_000);

    it.each([
      ['alone', []],
      ['with an image', [image]],
    ])(
      'runs the local command /usage sent %s, asking the model nothing',
      async (_name, images) => {
        const { result, requests } = await SentMessage.of('/usage', images);

        expect(requests).toBe(0);
        expect(result).toMatchObject({ subtype: 'success', num_turns: 0 });
      },
      60_000,
    );

    it('sends the text and image of a message that is no command', async () => {
      const { content } = await SentMessage.of('Look at this', [image]);

      expect(content).toContain('Look at this');
      expect(content).toContain(image.data);
    }, 60_000);
  },
);

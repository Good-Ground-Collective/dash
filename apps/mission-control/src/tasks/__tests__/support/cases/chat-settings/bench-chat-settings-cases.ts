import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import type {
  BenchTasksHarness,
  PairedBench,
} from '#src/tasks/__tests__/support/bench/bench-tasks-harness.ts';

const answeredSchema = z.object({
  messages: z.array(z.record(z.string(), z.unknown())),
});

/** What a bench's `GET …/messages` says of each message's settings. */
export class BenchChatSettingsCases {
  static define(
    bench: () => { harness: BenchTasksHarness; desk: PairedBench },
  ): void {
    describe('GET …/messages settings', () => {
      it('answers a message’s settings each time, and leaves them out of a message without', async () => {
        const { harness, desk } = bench();
        const { task, claimId } = await harness.chat.claimed({ bench: desk });
        const call = { bench: desk, taskId: task.id, claimId };
        await harness.chat.say({ taskId: task.id, text: 'Plain' });
        await harness.chat.say({
          taskId: task.id,
          text: 'Chosen',
          settings: { model: 'opus', effort: null },
        });

        const first = answeredSchema.parse(
          (await harness.chat.messages(call)).body,
        );
        const again = answeredSchema.parse(
          (await harness.chat.messages(call)).body,
        );

        expect(first.messages[0]).not.toHaveProperty('settings');
        expect(first.messages[1]).toMatchObject({
          settings: { model: 'opus', effort: null },
        });
        expect(again).toEqual(first);
      });
    });
  }
}

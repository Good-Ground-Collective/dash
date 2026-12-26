import { describe, expect, it } from 'vitest';
import { MissionControlError } from '#lib/api/mission-control-error.ts';
import { Following } from '#lib/needs-you/__tests__/support/following.ts';
import { SampleNeedsYouItems } from '#lib/needs-you/__tests__/support/sample-needs-you-items.ts';

/** What the feed does when Mission Control refuses an answer. */
export class AnswerRefusalCases {
  static define(): void {
    describe('LiveNeedsYou answer refusal', () => {
      it('reads the list again when Mission Control says the permission ask is not theirs', async () => {
        const item = SampleNeedsYouItems.question({
          id: 'aaaaaaaa-0000-4000-8000-000000000001',
          openedAt: '2026-11-27T12:00:00.000Z',
        });
        const [ask] = item.asks;
        if (ask === undefined) {
          throw new Error('The sample item asks a question');
        }
        const { feed, reads, answers } = Following.of({ initial: [item] });
        answers.failure = new MissionControlError({
          path: 'api/needs-you',
          status: 403,
          code: 'PERMISSION_ASK_NOT_YOURS',
        });

        await expect(
          feed.answer({ question: { item, ask }, answers: [] }),
        ).rejects.toBe(answers.failure);

        expect(reads.calls).toBe(1);
      });
    });
  }
}

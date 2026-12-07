import { afterEach, beforeEach, vi } from 'vitest';

import { fixedNow } from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { ObjectiveActivityWorld as World } from '#src/objectives/__tests__/support/activity/objective-activity-world.ts';
import { ObjectivesHarness } from '#src/objectives/__tests__/support/objectives-harness.ts';

const running: ObjectivesHarness[] = [];

/** Objectives harnesses seeded with the Launch records, stopped after each test. */
export class ObjectiveActivitySeeded {
  /** Fixes the clock and stops every harness this file started, after each of its tests. Call it once at the top of a test file. */
  static install(): void {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'], now: fixedNow });
    });

    afterEach(async () => {
      await Promise.all(
        running.splice(0).map(async (harness) => harness.stop()),
      );
      vi.useRealTimers();
    });
  }

  static async harness(): Promise<ObjectivesHarness> {
    const harness = new ObjectivesHarness();
    running.push(harness);
    await World.seed(harness);
    return harness;
  }

  /** A question of the given ticket that an artifact can be attached to. */
  static async question(
    harness: ObjectivesHarness,
    ticket: string,
  ): Promise<string> {
    const questionId = await World.ask(harness, { ticket });
    harness.artifacts.knowQuestion(questionId);
    harness.artifactTickets.knowQuestionTicket({ questionId, ticket });
    return questionId;
  }
}

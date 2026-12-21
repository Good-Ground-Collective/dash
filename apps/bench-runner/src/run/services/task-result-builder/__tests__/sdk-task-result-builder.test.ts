import { describe, expect, it } from 'vitest';

import { SdkTaskResultBuilder } from '#src/run/services/task-result-builder/sdk-task-result-builder.ts';

class FinishedRuns {
  of(answer: string): Parameters<SdkTaskResultBuilder['build']>[0] {
    return {
      outcome: {
        kind: 'finished',
        summary: {
          succeeded: true,
          sessionId: 's',
          answer,
          errors: [],
          costUsd: 0,
          numTurns: 1,
          durationMs: 1,
        },
      },
      facts: { sessionId: 's', pluginErrors: [] },
      elapsedMs: 1,
    };
  }
}

const finished = new FinishedRuns();

describe('SdkTaskResultBuilder', () => {
  it.each([0, -1, 1.5])('rejects an answer limit of %s', (answerLimitBytes) => {
    expect(() => new SdkTaskResultBuilder({ answerLimitBytes })).toThrow();
  });

  it('cuts the answer at the limit on a UTF-8 boundary', () => {
    const builder = new SdkTaskResultBuilder({ answerLimitBytes: 5 });

    const result = builder.build(finished.of('abcdéf'));

    expect(result.answer).toBe('abcd');
  });

  it('keeps an answer that fits', () => {
    const builder = new SdkTaskResultBuilder({ answerLimitBytes: 6 });

    expect(builder.build(finished.of('abcdé')).answer).toBe('abcdé');
  });
});

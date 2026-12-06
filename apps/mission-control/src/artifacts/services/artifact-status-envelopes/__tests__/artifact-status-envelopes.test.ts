import { describe, expect, it } from 'vitest';

import type { ArtifactStatusRecord } from '#src/artifacts/contracts/artifact-records.ts';
import { ArtifactStatusEnvelopes } from '#src/artifacts/services/artifact-status-envelopes/artifact-status-envelopes.ts';

/** Verdicts as the repository stores them. */
class RejectedVerdicts {
  static with(problemCount: number): ArtifactStatusRecord {
    return {
      versionId: '20000000-0000-4000-8000-000000000001',
      artifactId: '10000000-0000-4000-8000-000000000001',
      sessionId: 'session-1',
      version: 1,
      state: 'rejected',
      problems: Array.from({ length: problemCount }, (_, index) => ({
        code: 'hash-mismatch',
        message: `Problem ${index}`,
      })),
      reportedAt: new Date('2026-12-01T10:00:00.000Z'),
    };
  }
}

describe('ArtifactStatusEnvelopes.of', () => {
  it('keeps the first 20 of 25 stored problems in order and does not throw', () => {
    const record = RejectedVerdicts.with(25);

    const envelope = ArtifactStatusEnvelopes.of(record);

    expect(envelope.payload.problems).toHaveLength(20);
    expect(envelope.payload.problems).toEqual(record.problems.slice(0, 20));
  });

  it('keeps every problem when there are 20 or fewer', () => {
    const record = RejectedVerdicts.with(3);

    expect(ArtifactStatusEnvelopes.of(record).payload.problems).toEqual(
      record.problems,
    );
  });
});

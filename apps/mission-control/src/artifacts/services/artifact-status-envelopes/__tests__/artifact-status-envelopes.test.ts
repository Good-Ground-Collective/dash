import { describe, expect, it } from 'vitest';

import type { ArtifactStatusRecord } from '#src/artifacts/contracts/artifact-records.ts';
import { ArtifactStatusEnvelopes } from '#src/artifacts/services/artifact-status-envelopes/artifact-status-envelopes.ts';

const webOrigin = 'https://dash.example.test';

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

    const envelope = ArtifactStatusEnvelopes.of(record, webOrigin);

    expect(envelope.payload.problems).toHaveLength(20);
    expect(envelope.payload.problems).toEqual(record.problems.slice(0, 20));
  });

  it('keeps every problem when there are 20 or fewer', () => {
    const record = RejectedVerdicts.with(3);

    expect(
      ArtifactStatusEnvelopes.of(record, webOrigin).payload.problems,
    ).toEqual(record.problems);
  });

  it('links an accepted version to its artifact’s page', () => {
    const record: ArtifactStatusRecord = {
      ...RejectedVerdicts.with(0),
      state: 'accepted',
    };

    expect(ArtifactStatusEnvelopes.of(record, webOrigin).payload.url).toBe(
      `${webOrigin}/artifacts/10000000-0000-4000-8000-000000000001`,
    );
  });

  it('gives a rejected version no link and keeps the width a problem was found at', () => {
    const record: ArtifactStatusRecord = {
      ...RejectedVerdicts.with(0),
      problems: [{ code: 'overflow', message: 'Too wide.', width: 'compact' }],
    };

    const { payload } = ArtifactStatusEnvelopes.of(record, webOrigin);

    expect(payload.url).toBeUndefined();
    expect(payload.problems).toEqual(record.problems);
  });
});

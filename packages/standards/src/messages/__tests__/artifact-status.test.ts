import { describe, expect, it } from 'vitest';

import { MessageContract } from '#src/messages/__tests__/support/message-contract.js';
import {
  type ArtifactStatus,
  artifactProblemCodes,
  artifactStatus,
  artifactStatusStates,
} from '#src/messages/artifact-status.js';

await MessageContract.describe(artifactStatus);

type Payload = ArtifactStatus['payload'];
/** A payload change, left loose so a test can name a value the schema must refuse. */
interface PayloadChanges {
  state?: string;
  artifactVersion?: number;
  artifactId?: string;
  problems?: { code: string; message: string; width?: string | undefined }[];
}

const message = {
  schemaVersion: '1.0',
  kind: 'artifact.status',
  id: 'e1f2a3b4-5c6d-4e7f-8a9b-0c1d2e3f4a5b',
  emittedAt: '2026-11-27T10:15:00Z',
  payload: {
    sessionId: '3b7e9f20-5c4a-4d1e-8a6b-2f9c0d1e3a4b',
    artifactId: '6c1f8a42-7d3b-4e95-9a10-5b2e4c7d8f01',
    artifactVersion: 1,
    state: 'accepted',
    problems: [],
  },
};

/** Builds messages for the tests: a valid base with one part replaced. */
class StatusMessages {
  static withPayload(changes: PayloadChanges) {
    return { ...message, payload: { ...message.payload, ...changes } };
  }

  static accepts(candidate: ReturnType<typeof StatusMessages.withPayload>) {
    return artifactStatus.schema.safeParse(candidate).success;
  }

  static problems(count: number): Payload['problems'] {
    return Array.from({ length: count }, (_, index) => ({
      code: 'overflow',
      message: `Problem ${index}.`,
    }));
  }
}

const { withPayload, accepts, problems } = StatusMessages;

describe('artifactStatus', () => {
  it('lists its enums', () => {
    expect(artifactStatusStates).toEqual(['accepted', 'rejected']);
    expect(artifactProblemCodes).toEqual([
      'too-large',
      'hash-mismatch',
      'missing-viewport',
      'external-resource',
      'overflow',
      'render-failed',
      'unsupported-kind',
    ]);
  });

  it('parses a rejection with a width', () => {
    const rejected = withPayload({
      state: 'rejected',
      problems: [{ code: 'overflow', message: 'Too wide.', width: 'compact' }],
    });

    expect(artifactStatus.schema.parse(rejected)).toEqual(rejected);
  });

  it.each(artifactProblemCodes)('accepts the problem code %s', (code) => {
    expect(
      accepts(
        withPayload({ state: 'rejected', problems: [{ code, message: 'x' }] }),
      ),
    ).toBe(true);
  });

  it.each([
    { state: 'pending' },
    { artifactVersion: 0 },
    { artifactVersion: 1000 },
    { artifactId: 'not-a-uuid' },
    { problems: [{ code: 'bogus', message: 'x' }] },
    { problems: [{ code: 'overflow', message: '' }] },
    { problems: [{ code: 'overflow', message: 'a'.repeat(501) }] },
    { problems: [{ code: 'overflow', message: 'x', width: 'tall' }] },
  ])('rejects %j', (changes) => {
    expect(accepts(withPayload(changes))).toBe(false);
  });

  it.each([
    { count: 0, success: true },
    { count: 20, success: true },
    { count: 21, success: false },
  ])('accepts $count problems: $success', ({ count, success }) => {
    expect(
      accepts(withPayload({ state: 'rejected', problems: problems(count) })),
    ).toBe(success);
  });
});

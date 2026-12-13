import {
  agentAnswer,
  agentArtifact,
  agentQuestion,
} from '@good-ground-collective/agentic-communication-standards';
import { describe, expect, it } from 'vitest';

import { JsonSizeBound } from '#src/platform/services/json-size-bound/json-size-bound.ts';
import { maxMailboxEnvelopeBytes } from '#src/questions/definitions/mailbox-envelope-size/mailbox-envelope-size.ts';

describe('maxMailboxEnvelopeBytes', () => {
  it('is the largest schema bound rounded up to the next 64 KiB', () => {
    const bound = Math.max(
      JsonSizeBound.maxBytes(agentQuestion.schema),
      JsonSizeBound.maxBytes(agentArtifact.schema),
      JsonSizeBound.maxBytes(agentAnswer.schema),
    );

    expect(maxMailboxEnvelopeBytes % (64 * 1024)).toBe(0);
    expect(maxMailboxEnvelopeBytes).toBeGreaterThanOrEqual(bound);
    expect(maxMailboxEnvelopeBytes - bound).toBeLessThan(64 * 1024);
  });
});

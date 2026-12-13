import {
  agentAnswer,
  agentArtifact,
  agentQuestion,
} from '@good-ground-collective/agentic-communication-standards';
import { describe, expect, it } from 'vitest';

import { JsonSizeBound } from '#src/platform/services/json-size-bound/json-size-bound.ts';
import {
  MailboxEnvelopeSize,
  maxMailboxEnvelopeBytes,
  maxMailboxUnknownBytes,
} from '#src/questions/definitions/mailbox-envelope-size/mailbox-envelope-size.ts';

describe('maxMailboxEnvelopeBytes', () => {
  it('is the largest schema bound rounded up to the next cap step', () => {
    const bound = Math.max(
      JsonSizeBound.maxBytes(agentQuestion.schema),
      JsonSizeBound.maxBytes(agentArtifact.schema),
      JsonSizeBound.maxBytes(agentAnswer.schema),
    );

    expect(maxMailboxEnvelopeBytes % MailboxEnvelopeSize.CAP_STEP_BYTES).toBe(
      0,
    );
    expect(maxMailboxEnvelopeBytes).toBeGreaterThanOrEqual(bound);
    expect(maxMailboxEnvelopeBytes - bound).toBeLessThan(
      MailboxEnvelopeSize.CAP_STEP_BYTES,
    );
  });
});

describe('MailboxEnvelopeSize.overUnknownBudget', () => {
  const kept = { kind: 'agent.question', payload: {} };
  const padded = (length: number) => ({ ...kept, pad: 'x'.repeat(length) });
  const overhead =
    MailboxEnvelopeSize.bytes(padded(0)) - MailboxEnvelopeSize.bytes(kept);
  const exactLength = maxMailboxUnknownBytes - overhead;

  it('measures the unknown bytes exactly at the budget', () => {
    expect(
      MailboxEnvelopeSize.bytes(padded(exactLength)) -
        MailboxEnvelopeSize.bytes(kept),
    ).toBe(maxMailboxUnknownBytes);
  });

  it('accepts unknown fields adding exactly the budget', () => {
    expect(
      MailboxEnvelopeSize.overUnknownBudget(padded(exactLength), kept),
    ).toBeUndefined();
  });

  it('refuses unknown fields one byte over the budget', () => {
    expect(
      MailboxEnvelopeSize.overUnknownBudget(padded(exactLength + 1), kept),
    ).toMatchObject({ valid: false, reason: 'too-large' });
  });
});

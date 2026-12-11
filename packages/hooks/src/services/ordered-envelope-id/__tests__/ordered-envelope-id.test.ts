import { agentAnswer } from '@good-ground-collective/agentic-communication-standards';
import { describe, expect, it } from 'vitest';

import { OrderedEnvelopeId } from '#src/services/ordered-envelope-id/ordered-envelope-id.js';

describe('OrderedEnvelopeId', () => {
  it('makes a UUIDv7 that the standards schema accepts', () => {
    const id = OrderedEnvelopeId.at(Date.now());

    expect(id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    expect(
      agentAnswer.schema.safeParse({
        schemaVersion: agentAnswer.version,
        kind: agentAnswer.kind,
        id,
        emittedAt: new Date().toISOString(),
        payload: {
          questionId: OrderedEnvelopeId.at(Date.now()),
          sessionId: 'session-1',
          outcome: 'withdrawn',
          reason: 'agent',
          answeredIn: 'terminal',
          answers: [],
        },
      }).success,
    ).toBe(true);
  });

  it('sorts a later ID after an earlier one, even in the same millisecond', () => {
    const now = Date.now();

    for (let attempt = 0; attempt < 200; attempt += 1) {
      const question = OrderedEnvelopeId.at(now);
      const withdrawal = OrderedEnvelopeId.after(question, now);

      expect(`${withdrawal}.json` > `${question}.json`).toBe(true);
    }
  });

  it('stays after a question stamped in the future', () => {
    const question = OrderedEnvelopeId.at(Date.now() + 5_000);

    expect(OrderedEnvelopeId.after(question, Date.now()) > question).toBe(true);
  });
});

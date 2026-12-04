import { describe, expect, it } from 'vitest';
import type { z } from 'zod';

import { MessageContract } from '#src/messages/__tests__/support/message-contract.js';
import {
  agentAnswer,
  agentAnswerOutcomes,
  agentAnswerReasons,
} from '#src/messages/agent/agent-answer.js';

type Payload = z.infer<typeof agentAnswer.payload>;

await MessageContract.describe(agentAnswer);

const base: Payload = {
  questionId: '6f1c2a4e-8b3d-4c5e-9f70-1a2b3c4d5e6f',
  sessionId: 'session-1',
  outcome: 'answered',
  answeredIn: 'dash',
  answers: [{ question: 'Which?', selected: ['A'] }],
};

describe('agentAnswer limits', () => {
  const accepts = (payload: Payload) =>
    agentAnswer.payload.safeParse(payload).success;

  it('lists the outcomes', () => {
    expect(agentAnswerOutcomes).toEqual(['answered', 'withdrawn', 'cancelled']);
  });

  it('accepts four answers and rejects five', () => {
    const entry = { question: 'Q', selected: [] };
    expect(accepts({ ...base, answers: Array(4).fill(entry) })).toBe(true);
    expect(accepts({ ...base, answers: Array(5).fill(entry) })).toBe(false);
  });

  it('limits selected labels to four of 200 characters', () => {
    const answer = (selected: string[]) => ({
      ...base,
      answers: [{ question: 'Q', selected }],
    });
    expect(accepts(answer(['a', 'b', 'c', 'd']))).toBe(true);
    expect(accepts(answer(['a', 'b', 'c', 'd', 'e']))).toBe(false);
    expect(accepts(answer(['a'.repeat(200)]))).toBe(true);
    expect(accepts(answer(['a'.repeat(201)]))).toBe(false);
  });

  it('limits other to 4000 characters', () => {
    const answer = (other: string) => ({
      ...base,
      answers: [{ question: 'Q', selected: [], other }],
    });
    expect(accepts(answer('a'.repeat(4000)))).toBe(true);
    expect(accepts(answer('a'.repeat(4001)))).toBe(false);
    expect(accepts(answer(''))).toBe(false);
  });

  it('accepts each withdrawal reason, or none', () => {
    expect(agentAnswerReasons).toEqual(['away-off', 'agent']);
    const withdrawn: Payload = { ...base, outcome: 'withdrawn', answers: [] };
    expect(accepts({ ...withdrawn, reason: 'away-off' })).toBe(true);
    expect(accepts({ ...withdrawn, reason: 'agent' })).toBe(true);
    expect(accepts(withdrawn)).toBe(true);
  });

  it('rejects a questionId that is not a UUID', () => {
    expect(accepts({ ...base, questionId: 'q-1' })).toBe(false);
  });
});

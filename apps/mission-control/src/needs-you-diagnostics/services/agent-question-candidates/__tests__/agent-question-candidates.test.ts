import { describe, expect, it } from 'vitest';

import type { AgentNeedsYouItem } from '#src/agents/contracts/needs-you-item.ts';
import type { AgentQuestionRecord } from '#src/agents/repositories/needs-you-items/needs-you-item-diagnostics.ts';
import { AgentQuestionCandidates } from '#src/needs-you-diagnostics/services/agent-question-candidates/agent-question-candidates.ts';

const item: AgentNeedsYouItem = {
  id: '00000000-0000-4000-8000-0000000000c1',
  reportedBy: '00000000-0000-4000-8000-0000000000b1',
  sessionId: 'session-1',
  agentId: null,
  kind: 'needs_input',
  question: { text: ' Which database? ' },
  where: {
    harness: 'claude-code',
    machine: 'studio-mini',
    benchId: null,
    reporterName: 'octo-dev',
    hue: 'blue',
  },
  sessionSummary: null,
  openedAt: '2026-12-04T09:00:00.000Z',
  resolvedAt: null,
};

class Candidates {
  static of(record: Partial<AgentQuestionRecord> & { resolved?: boolean }) {
    const [candidate] = AgentQuestionCandidates.of([
      {
        item: {
          ...item,
          resolvedAt:
            record.resolved === true ? '2026-12-04T10:00:00.000Z' : null,
          ...record.item,
        },
        resolvedReason: record.resolvedReason ?? null,
      },
    ]);
    if (candidate === undefined) throw new TypeError('No candidate');
    return candidate;
  }
}

describe('AgentQuestionCandidates', () => {
  it('raises an open question and says the agent is waiting', () => {
    expect(Candidates.of({})).toMatchObject({
      source: 'agent_question',
      outcome: 'raised',
      subject: 'Which database?',
      decidedAt: '2026-12-04T09:00:00.000Z',
      agent: { reporterName: 'octo-dev', harness: 'claude-code' },
      reason: {
        code: 'open',
        text: 'Open: the agent is waiting on you',
      },
    });
  });

  it.each([
    ['answered', 'the agent left needs-input, so it was answered or moved on'],
    ['session_ended', 'the agent’s session ended'],
    ['resumed', 'the agent’s session started responding again'],
    ['session_lost', 'Dash lost the agent’s session'],
    ['dismissed', 'you dismissed it'],
  ] as const)('says a question closed as %s in words', (reason, words) => {
    expect(
      Candidates.of({ resolved: true, resolvedReason: reason }),
    ).toMatchObject({
      reason: { code: reason, text: `Closed: ${words}` },
    });
  });

  it('says a question that closed before Dash recorded why', () => {
    expect(Candidates.of({ resolved: true })).toMatchObject({
      reason: {
        code: 'unrecorded',
        text: 'Closed before Dash recorded why',
      },
    });
  });

  it('names a question with no text, and one whose session is gone, without an agent', () => {
    expect(
      Candidates.of({ item: { ...item, question: null, where: null } }),
    ).toMatchObject({ subject: 'An agent asked for input', agent: null });
  });
});

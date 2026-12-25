import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { agentProfilePeople } from '#src/agent-profiles/__tests__/support/agent-profile-fixtures.ts';

import { InMemoryLentClaudeTokenStore } from '#src/agent-profiles/__tests__/support/claude-tokens/in-memory-lent-claude-token-store.ts';
import { LentClaudeTokenWorld } from '#src/agent-profiles/__tests__/support/claude-tokens/lent-claude-token-world.ts';

const reading = {
  status: 'allowed_warning',
  rateLimitType: 'five_hour',
  utilization: 0.75,
  resetsAt: '2026-03-01T15:00:00Z',
  observedAt: '2026-03-01T12:00:00Z',
} as const;

let claudeTokens: LentClaudeTokenWorld;
let claudeTokenId: string;

beforeEach(async () => {
  claudeTokens = new LentClaudeTokenWorld({
    store: new InMemoryLentClaudeTokenStore(),
  });
  claudeTokenId = await claudeTokens.lend({ agentId: 'agent' });
});
afterEach(() => {
  vi.useRealTimers();
});

describe('StoredClaudeTokenRunReports', () => {
  const stored = () => claudeTokens.tokens.find({ id: claudeTokenId });

  it('keeps a five-hour reading and tells the owner', async () => {
    await claudeTokens.runReports.record({ claudeTokenId, reading });

    await expect(stored()).resolves.toMatchObject({
      rateLimitStatus: 'allowed_warning',
      fiveHourUtilization: 0.75,
      fiveHourResetsAt: new Date(reading.resetsAt),
      observedAt: new Date(reading.observedAt),
    });
    expect(claudeTokens.announced).toEqual([
      { userId: agentProfilePeople.ada, claudeTokenId },
    ]);
  });

  it('keeps a use above the whole limit as the whole limit', async () => {
    await claudeTokens.runReports.record({
      claudeTokenId,
      reading: { ...reading, utilization: 1.4 },
    });

    await expect(stored()).resolves.toMatchObject({ fiveHourUtilization: 1 });
  });

  it('ignores a reading no newer than the one held', async () => {
    await claudeTokens.runReports.record({ claudeTokenId, reading });
    await claudeTokens.runReports.record({
      claudeTokenId,
      reading: {
        ...reading,
        utilization: 0.1,
        observedAt: '2026-03-01T11:00:00Z',
      },
    });

    await expect(stored()).resolves.toMatchObject({
      fiveHourUtilization: 0.75,
    });
    expect(claudeTokens.announced).toHaveLength(1);
  });

  it.each([
    ['of another window', { ...reading, rateLimitType: 'seven_day' }],
    ['of an unnamed window', { ...reading, rateLimitType: undefined }],
    [
      'with an unknown status',
      { ...reading, rateLimitType: 'seven_day', status: 'throttled' },
    ],
    [
      'of the five-hour window with an unknown status',
      {
        ...reading,
        status: 'throttled',
      },
    ],
  ])('drops a reading %s', async (_name, dropped) => {
    await claudeTokens.runReports.record({ claudeTokenId, reading: dropped });

    await expect(stored()).resolves.toMatchObject({ observedAt: null });
    expect(claudeTokens.announced).toEqual([]);
  });
});

describe('StoredClaudeTokenRunReports across limits and clocks', () => {
  const stored = () => claudeTokens.tokens.find({ id: claudeTokenId });

  const rejection = {
    status: 'rejected',
    observedAt: '2026-03-01T13:00:00Z',
  } as const;

  it.each([
    [
      'a seven-day limit',
      {
        ...rejection,
        rateLimitType: 'seven_day',
        utilization: 1,
        resetsAt: '2026-03-06T00:00:00Z',
      },
      new Date('2026-03-06T00:00:00Z'),
    ],
    ['an unnamed limit with no reset', rejection, null],
  ])(
    'keeps a rejection by %s, leaving the five-hour use',
    async (_name, rejected, resetsAt) => {
      await claudeTokens.runReports.record({ claudeTokenId, reading });
      await claudeTokens.runReports.record({
        claudeTokenId,
        reading: rejected,
      });

      await expect(stored()).resolves.toMatchObject({
        rateLimitStatus: 'rejected',
        fiveHourUtilization: 0.75,
        fiveHourResetsAt: resetsAt,
        observedAt: new Date(rejection.observedAt),
      });
      expect(claudeTokens.announced).toHaveLength(2);
    },
  );

  it('does not let a fast clock hold back the next reading', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime('2026-03-01T12:00:00Z');
    await claudeTokens.runReports.record({
      claudeTokenId,
      reading: { ...reading, observedAt: '2027-01-01T00:00:00Z' },
    });
    vi.setSystemTime('2026-03-01T12:05:00Z');
    await claudeTokens.runReports.record({
      claudeTokenId,
      reading: {
        ...reading,
        utilization: 0.8,
        observedAt: '2026-03-01T12:05:00Z',
      },
    });

    await expect(stored()).resolves.toMatchObject({
      fiveHourUtilization: 0.8,
      observedAt: new Date('2026-03-01T12:05:00Z'),
    });
  });
});

import { describe, expect, it } from 'vitest';
import type { AgentProfile } from '#lib/api/agent-profiles/agent-profile-contracts.ts';
import type { ClaudeToken } from '#lib/api/claude-tokens/claude-token-contracts.ts';
import { MissionRunDefaults } from '#lib/objectives/mission-start/mission-run-defaults.ts';
import type { TaskBenchChoices } from '#lib/tasks/task-bench-choices.ts';

const now = new Date('2026-12-24T12:00:00Z');

/** A token lent to Goodie and a bench, as the defaults read them. */
class Fixtures {
  static token(
    id: string,
    props: {
      pinned?: boolean;
      used?: number;
      rejected?: boolean;
      lastUsedAt?: string;
      broken?: boolean;
    } = {},
  ): ClaudeToken {
    return {
      id,
      label: id,
      lastFour: 'abcd',
      broken: props.broken ?? false,
      lastUsedAt: props.lastUsedAt ?? null,
      fiveHour: {
        utilization: props.used ?? 0,
        resetsAt: '2026-12-24T17:00:00Z',
        status: props.rejected ? 'rejected' : 'allowed',
        observedAt: '2026-12-24T11:00:00Z',
      },
      lentTo: [{ agentProfileId: 'goodie', pinned: props.pinned ?? false }],
    };
  }

  /** The token Goodie would get from these. */
  static chosen(tokens: ClaudeToken[]): string {
    return MissionRunDefaults.claudeTokenId({ agentId: 'goodie', tokens, now });
  }

  /** Goodie, whose default bench is `benchId`, or with no bench of its own. */
  static agent(benchId: string | null): AgentProfile {
    return {
      id: 'goodie',
      name: 'Goodie',
      persona: '',
      personaEnabled: false,
      plugins: [],
      benches:
        benchId === null
          ? []
          : [{ benchId, benchName: benchId, isDefault: true }],
      githubApp: null,
      archivedAt: null,
    };
  }

  static choices(capacity: number, used: number): TaskBenchChoices {
    return {
      defaultBenchId: 'mini',
      benches: [
        {
          benchId: 'mini',
          name: 'Mini',
          online: true,
          allowed: true,
          ready: true,
          reason: null,
          chat: true,
          slots: { capacity, used },
        },
      ],
    };
  }
}

describe('MissionRunDefaults.claudeTokenId', () => {
  it('picks the pinned token over one with more room', () => {
    expect(
      Fixtures.chosen([
        Fixtures.token('fresh'),
        Fixtures.token('held', { pinned: true, used: 0.9 }),
      ]),
    ).toBe('held');
  });

  it('passes over a rejected pinned token', () => {
    expect(
      Fixtures.chosen([
        Fixtures.token('held', { pinned: true, rejected: true }),
        Fixtures.token('spare', { used: 0.5 }),
      ]),
    ).toBe('spare');
  });

  it.each([
    { observedAt: '2026-12-24T08:00:00Z', picked: 'spare' },
    { observedAt: '2026-12-24T06:00:00Z', picked: 'held' },
  ])(
    'holds a rejection naming no reset for five hours from $observedAt',
    ({ observedAt, picked }) => {
      const held = Fixtures.token('held', { pinned: true });
      held.fiveHour = {
        utilization: null,
        resetsAt: null,
        status: 'rejected',
        observedAt,
      };

      expect(Fixtures.chosen([held, Fixtures.token('spare')])).toBe(picked);
    },
  );

  it('picks the token with most of its window left', () => {
    expect(
      Fixtures.chosen([
        Fixtures.token('tired', { used: 0.8 }),
        Fixtures.token('fresh', { used: 0.1 }),
      ]),
    ).toBe('fresh');
  });

  it('picks none when none is lent to the agent', () => {
    expect(
      MissionRunDefaults.claudeTokenId({
        agentId: 'triage',
        tokens: [Fixtures.token('held')],
        now,
      }),
    ).toBe('');
  });
});

describe('MissionRunDefaults.claudeTokenId on a headroom tie', () => {
  it.each([
    {
      tie: 'the one used longest ago',
      tokens: [
        Fixtures.token('a-recent', { lastUsedAt: '2026-12-24T11:00:00Z' }),
        Fixtures.token('b-stale', { lastUsedAt: '2026-12-20T11:00:00Z' }),
      ],
      picked: 'b-stale',
    },
    {
      tie: 'a never used one over a used one',
      tokens: [
        Fixtures.token('a-used', { lastUsedAt: '2026-12-20T11:00:00Z' }),
        Fixtures.token('b-unused'),
      ],
      picked: 'b-unused',
    },
    {
      tie: 'the first by id when last used together',
      tokens: [Fixtures.token('second'), Fixtures.token('first')],
      picked: 'first',
    },
  ])('breaks a headroom tie by $tie', ({ tokens, picked }) => {
    expect(Fixtures.chosen(tokens)).toBe(picked);
  });
});

describe('MissionRunDefaults on a broken token', () => {
  const tokens = [
    Fixtures.token('broken', { pinned: true, broken: true }),
    Fixtures.token('spare', { used: 0.9 }),
  ];

  it('leaves it out of the tokens offered', () => {
    expect(
      MissionRunDefaults.lentTokens({ agentId: 'goodie', tokens }).map(
        ({ id }) => id,
      ),
    ).toEqual(['spare']);
  });

  it.each([
    { left: 'another', offered: tokens, picked: 'spare' },
    { left: 'no other', offered: tokens.slice(0, 1), picked: '' },
  ])('never chooses it, with $left lent', ({ offered, picked }) => {
    expect(Fixtures.chosen(offered)).toBe(picked);
  });
});

describe('MissionRunDefaults.benchId', () => {
  it.each([
    { from: 'the agent’s default', own: 'mini', person: 'studio', id: 'mini' },
    { from: 'the person’s default', own: null, person: 'mini', id: 'mini' },
    { from: 'neither when unlisted', own: 'gone', person: 'lost', id: '' },
  ])('takes $from', ({ own, person, id }) => {
    expect(
      MissionRunDefaults.benchId({
        agent: Fixtures.agent(own),
        benches: { ...Fixtures.choices(8, 0), defaultBenchId: person },
      }),
    ).toBe(id);
  });
});

describe('MissionRunDefaults.ticketsInFlight', () => {
  it.each([
    { capacity: 8, used: 0, tickets: 3 },
    { capacity: 4, used: 1, tickets: 2 },
    { capacity: 2, used: 2, tickets: 1 },
  ])(
    'leaves a slot for the mission: $used of $capacity taken gives $tickets',
    ({ capacity, used, tickets }) => {
      expect(
        MissionRunDefaults.ticketsInFlight({
          benchId: 'mini',
          benches: Fixtures.choices(capacity, used),
        }),
      ).toBe(tickets);
    },
  );
});

import type {
  EpicObjective,
  InitiativeObjective,
  Objectives,
} from '#lib/api/objectives-contracts.ts';

type Connection = Objectives['connections'][number];

/** Objectives as Mission Control sends them, with only what a test cares about spelled out. */
export class SampleObjectives {
  static connection(overrides: Partial<Connection> = {}): Connection {
    return {
      id: 'c-acme',
      provider: 'github',
      accountLogin: 'acme-labs',
      site: null,
      lastSyncedAt: new Date('2026-11-27T11:55:00Z'),
      lastError: null,
      truncated: false,
      droppedKeys: [],
      ...overrides,
    };
  }

  static epic(overrides: Partial<EpicObjective> = {}): EpicObjective {
    return {
      id: 'E_1',
      connectionId: 'c-acme',
      provider: 'github',
      title: 'Sign-in with passkeys',
      url: 'https://github.com/acme-labs/api/issues/10',
      status: 'active',
      priority: { value: 'P1', source: 'tracker' },
      dueDate: { value: '2026-12-12', source: 'tracker' },
      progress: { source: 'tracker', done: 3, review: 0, doing: 0, total: 5 },
      lastActivityAt: new Date('2026-11-27T09:00:00Z'),
      latestUpdate: null,
      nextTicket: null,
      tasks: { items: [], total: 0, urls: [] },
      hints: [],
      dueAfterInitiative: false,
      ...overrides,
    };
  }

  static initiative(
    overrides: Partial<InitiativeObjective> = {},
  ): InitiativeObjective {
    return {
      id: 'PVT_1',
      connectionId: 'c-acme',
      provider: 'github',
      title: 'Launch',
      url: 'https://github.com/orgs/acme-labs/projects/1',
      status: 'active',
      priority: null,
      dueDate: null,
      progress: { source: 'tracker', done: 0, review: 0, doing: 0, total: 1 },
      lastActivityAt: new Date('2026-11-27T09:00:00Z'),
      latestUpdate: null,
      nextTicket: null,
      hints: [],
      epics: [SampleObjectives.epic()],
      tasks: { items: [], total: 0, urls: [] },
      standalone: false,
      ...overrides,
    };
  }

  /** An epic with two tasks listed out of four, so two are left on GitHub. */
  static epicWithTasks(): EpicObjective {
    return SampleObjectives.epic({
      tasks: {
        total: 4,
        urls: [],
        items: [
          {
            id: 'I_1',
            title: 'Rate-limit sign-in attempts',
            url: 'https://github.com/acme-labs/api/issues/11',
            state: 'open',
            statusName: 'In Review',
            stage: 'review',
            assignees: ['grace', 'ada'],
          },
          {
            id: 'I_2',
            title: 'Hash recovery codes',
            url: 'https://github.com/acme-labs/api/issues/12',
            state: 'closed',
            statusName: 'Won’t Do',
            stage: 'wont_do',
            assignees: [],
          },
        ],
      },
    });
  }

  static objectives(overrides: Partial<Objectives> = {}): Objectives {
    return {
      connections: [SampleObjectives.connection()],
      initiatives: [SampleObjectives.initiative()],
      ...overrides,
    };
  }
}

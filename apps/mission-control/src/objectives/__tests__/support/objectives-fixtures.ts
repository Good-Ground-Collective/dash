import type {
  Epic,
  Initiative,
  TaskTracker,
  TicketActivity,
  Ticket,
  TrackerQuery,
  TrackerSnapshot,
} from '@dash/integrations-core';

import type { ObjectiveSyncTarget } from '#src/objectives/contracts/objective-records.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

export const adaId = '00000000-0000-4000-8000-00000000000a';
export const graceId = '00000000-0000-4000-8000-00000000000b';
/** A member of Ada's workspace who has connected nothing. */
export const linusId = '00000000-0000-4000-8000-00000000000c';
/** A workspace other than the founding one: Grace's, in the objective tests. */
export const otherWorkspaceId = '00000000-0000-4000-8000-0000000000b0';
export const agentId = '00000000-0000-4000-8000-0000000000c1';
export const thumbnailOrigin = 'https://artifacts.example.test';
export const ownedId = '10000000-0000-4000-8000-000000000001';
export const personalId = '10000000-0000-4000-8000-000000000002';
export const fixedNow = new Date('2026-11-26T12:00:00.000Z');

const recently = '2026-11-25T09:00:00.000Z';

/** A provider task tracker that answers with a set snapshot, or fails, and records each query. */
export class FakeTaskTracker implements TaskTracker {
  readonly queries: TrackerQuery[] = [];
  snapshot: TrackerSnapshot = ObjectivesFixtures.snapshot();
  failure: Error | null = null;

  async read(query: TrackerQuery): Promise<TrackerSnapshot> {
    this.queries.push(query);
    if (this.failure !== null) {
      throw this.failure;
    }
    return this.snapshot;
  }
}

/**
 * Acme's tracker. Launch (due 2026-12-31) holds epic 1 (P2, due after Launch, one of three
 * tickets closed), epic 2 (P1, due 2026-12-01, no tickets, quiet since November 1) and
 * epic 3 (P1, every ticket closed). Billing has no priority or due date, Docs is open and
 * empty, and Archive is closed.
 */
export class ObjectivesFixtures {
  static target(
    overrides: Partial<ObjectiveSyncTarget> = {},
  ): ObjectiveSyncTarget {
    return {
      connectionId: ownedId,
      workspaceId: foundingWorkspaceId,
      provider: 'github',
      installationId: '42',
      account: { login: 'acme', kind: 'organization' },
      connectedBy: adaId,
      suspended: false,
      lastAttemptedAt: null,
      rateLimitedUntil: null,
      ...overrides,
    };
  }

  static initiative(
    props: Pick<Initiative, 'externalId' | 'title'> & Partial<Initiative>,
  ): Initiative {
    return {
      provider: 'github',
      url: `https://github.com/orgs/acme/projects/${props.externalId}`,
      level: 'initiative',
      description: null,
      engineer: null,
      state: 'open',
      ...ObjectivesFixtures.status(props.state),
      priority: null,
      dueDate: null,
      lastActivityAt: recently,
      scopeKey: null,
      labels: [],
      projectStatus: null,
      statusCategory: null,
      ...props,
    };
  }

  static epic(props: Pick<Epic, 'externalId'> & Partial<Epic>): Epic {
    return {
      provider: 'github',
      url: `https://github.com/acme/app/issues/${props.externalId}`,
      level: 'epic',
      description: null,
      engineer: null,
      title: `Epic ${props.externalId}`,
      state: 'open',
      ...ObjectivesFixtures.status(props.state),
      priority: null,
      dueDate: null,
      lastActivityAt: recently,
      scopeKey: null,
      labels: [],
      projectStatus: null,
      statusCategory: null,
      initiativeIds: ['PVT_launch'],
      ...props,
    };
  }

  static ticket(
    props: Pick<Ticket, 'externalId' | 'epicId' | 'position'> & Partial<Ticket>,
  ): Ticket {
    return {
      provider: 'github',
      url: `https://github.com/acme/app/issues/${props.externalId}`,
      level: 'ticket',
      assignees: [],
      blockedByIds: [],
      title: `Ticket ${props.externalId}`,
      state: 'open',
      ...ObjectivesFixtures.status(props.state),
      priority: null,
      dueDate: null,
      lastActivityAt: recently,
      scopeKey: null,
      labels: [],
      projectStatus: null,
      statusCategory: null,
      ...props,
    };
  }

  static snapshot(): TrackerSnapshot {
    const { initiative, ticket } = ObjectivesFixtures;
    return {
      initiatives: [
        initiative({ externalId: 'PVT_billing', title: 'Billing' }),
        initiative({
          externalId: 'PVT_launch',
          title: 'Launch',
          dueDate: '2026-12-31',
          description: '## Launch\n\nShip the new billing flow.',
        }),
        initiative({ externalId: 'PVT_docs', title: 'Docs' }),
        initiative({
          externalId: 'PVT_archive',
          title: 'Archive',
          state: 'closed',
        }),
      ],
      epics: ObjectivesFixtures.epics(),
      tickets: [
        ticket({
          externalId: 'T1',
          epicId: 'E1',
          position: 0,
          state: 'closed',
        }),
        ticket({
          externalId: 'T2',
          epicId: 'E1',
          position: 1,
          priority: 'P3',
          assignees: ['grace'],
        }),
        ticket({ externalId: 'T3', epicId: 'E1', position: 2, priority: 'P1' }),
        ticket({
          externalId: 'T4',
          epicId: 'E3',
          position: 0,
          state: 'closed',
        }),
      ],
      activity: ObjectivesFixtures.activity(),
      truncated: false,
    };
  }

  private static epics(): Epic[] {
    const { epic } = ObjectivesFixtures;
    return [
      epic({
        externalId: 'E1',
        priority: 'P2',
        dueDate: '2027-01-15',
        engineer: {
          name: 'Grace Hopper',
          avatarUrl: 'https://avatars.example.test/grace.png',
          source: 'jira-idea',
          inherited: true,
        },
      }),
      epic({
        externalId: 'E2',
        priority: 'P1',
        dueDate: '2026-12-01',
        lastActivityAt: '2026-11-01T09:00:00.000Z',
      }),
      epic({ externalId: 'E3', priority: 'P1' }),
    ];
  }

  /** A closed work item is Done and anything else is To do, unless a test names its own stage. */
  private static status(state: 'open' | 'closed' | undefined) {
    return state === 'closed'
      ? { statusName: 'Done', stage: 'done' as const }
      : { statusName: 'To do', stage: 'todo' as const };
  }

  private static activity(): TicketActivity[] {
    return [
      {
        ticketId: 'T1',
        kind: 'ticket_closed',
        occurredAt: '2026-11-24T10:00:00.000Z',
        actor: null,
        url: 'https://github.com/acme/app/issues/T1',
      },
      {
        ticketId: 'T2',
        kind: 'commented',
        occurredAt: '2026-11-25T08:00:00.000Z',
        actor: 'grace',
        url: 'https://github.com/acme/app/issues/T2#comment',
      },
    ];
  }
}

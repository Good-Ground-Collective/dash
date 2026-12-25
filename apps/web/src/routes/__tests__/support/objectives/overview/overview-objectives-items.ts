import { StubObjectiveBase } from '#support/objectives/stub-base/stub-objective-base.ts';
import type {
  StubObjective,
  StubTask,
} from '#support/objectives/stub-objective-types.ts';

/**
 * One initiative for the Overview: a finished epic, the epic the `initiative` mission has in
 * flight, one not started, one with the 50 tickets a capped read stops at and one with none.
 */
export class OverviewObjectivesItems {
  static initiatives(): StubObjective[] {
    return [
      {
        ...StubObjectiveBase.of('PVT_launch', 'Public launch', null),
        url: 'https://github.com/orgs/acme-labs/projects/1',
        progress: { done: 1, total: 5 },
        epics: [
          OverviewObjectivesItems.retired(),
          OverviewObjectivesItems.passkeys(),
          OverviewObjectivesItems.billing(),
          OverviewObjectivesItems.statusPage(),
          {
            ...StubObjectiveBase.of('E_empty', 'Native share sheet', 14),
            tasks: [],
          },
        ],
      },
    ];
  }

  private static retired(): StubObjective {
    return {
      ...StubObjectiveBase.of('E_retire', 'Retire the legacy login', 13),
      closed: true,
      progress: { done: 5, total: 5 },
      firstTaskIssue: 300,
      tasks: OverviewObjectivesItems.numbered('Remove old form', 5, true),
    };
  }

  private static passkeys(): StubObjective {
    return {
      ...StubObjectiveBase.of('E_passkeys', 'Sign-in with passkeys', 10),
      progress: { done: 1, review: 1, doing: 1, total: 4 },
      firstTaskIssue: 310,
      tasks: [
        {
          title: 'Rate-limit sign-in attempts',
          status: 'In Progress',
          stage: 'doing',
        },
        {
          title: 'Show a passkey nickname',
          status: 'In Review',
          stage: 'review',
        },
        { title: 'Explain a refused passkey' },
        { title: 'Hash recovery codes', closed: true },
      ],
    };
  }

  private static billing(): StubObjective {
    return {
      ...StubObjectiveBase.of('E_billing', 'Billing page', 11),
      progress: { done: 0, total: 3 },
      firstTaskIssue: 320,
      tasks: OverviewObjectivesItems.numbered('Billing step', 3),
    };
  }

  private static statusPage(): StubObjective {
    return {
      ...StubObjectiveBase.of(
        'E_status',
        'A status page anyone can read during an outage',
        12,
      ),
      progress: { done: 0, total: 50 },
      firstTaskIssue: 400,
      tasks: OverviewObjectivesItems.numbered('Status check', 50),
    };
  }

  private static numbered(
    title: string,
    count: number,
    closed = false,
  ): StubTask[] {
    return Array.from({ length: count }, (_, index) => ({
      title: `${title} ${String(index + 1)}`,
      closed,
    }));
  }
}

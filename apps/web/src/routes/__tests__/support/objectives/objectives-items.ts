import { DescriptionLengthItems } from '#support/objectives/detail/description-length-items.ts';
import { StubObjectiveBase } from '#support/objectives/stub-base/stub-objective-base.ts';
import { StatusStagesRestaging } from '#support/objectives/status-stages/status-stages-restaging.ts';
import type {
  StubObjective,
  StubOverlay,
  StubTask,
  TaskRestager,
} from './stub-objective-types.ts';

export const acmeConnectionId = '0b7d6a1e-1111-4c1a-9a51-2f1f6a3c0001';
export const jiraConnectionId = '0b7d6a1e-1111-4c1a-9a51-2f1f6a3c0002';

export type {
  StubObjective,
  StubOverlay,
  StubTask,
} from './stub-objective-types.ts';

const repo = StubObjectiveBase.REPO;
const maxTasksPerEpic = 25;

/** The populated tracker for `ObjectivesStub`: two active initiatives, a parked epic and a closed initiative. */
export class ObjectivesItems {
  static initiatives(): StubObjective[] {
    return [
      {
        ...StubObjectiveBase.of('PVT_launch', 'Public launch', null),
        url: 'https://github.com/orgs/acme-labs/projects/1',
        priority: 'P1',
        dueDate: '2026-12-18',
        progress: { done: 1, total: 3 },
        update: ObjectivesItems.update('grace', 'Hash recovery codes', 45),
        next: 'Rate-limit sign-in attempts',
        epics: ObjectivesItems.launchEpics(),
      },
      {
        ...StubObjectiveBase.of('PVT_docs', 'Docs refresh', null),
        url: 'https://github.com/orgs/acme-labs/projects/2',
        progress: { done: 100, total: 120 },
        hints: ['no_recent_activity'],
        epics: ObjectivesItems.docsEpics(),
      },
      {
        ...StubObjectiveBase.of('PVT_beta', 'Private beta', null),
        url: 'https://github.com/orgs/acme-labs/projects/3',
        closed: true,
        priority: 'P2',
        progress: { done: 1, total: 1 },
        hints: ['all_epics_closed'],
        epics: ObjectivesItems.betaEpics(),
      },
    ];
  }

  static wire(props: {
    item: StubObjective;
    overlay: StubOverlay | undefined;
    claimed: boolean;
  }) {
    const { item, overlay } = props;
    const field = (tracker: string | null, dash: string | null | undefined) =>
      tracker !== null
        ? { value: tracker, source: 'tracker' }
        : dash === null || dash === undefined
          ? null
          : { value: dash, source: 'dash' };
    const parked = overlay?.parked === true;
    const percent = overlay?.manualProgress ?? null;
    return {
      id: item.id,
      connectionId:
        item.provider === 'jira' ? jiraConnectionId : acmeConnectionId,
      provider: item.provider ?? 'github',
      title: item.title,
      url: item.url,
      status: item.closed ? 'done' : parked ? 'parked' : 'active',
      priority: field(props.claimed ? 'P1' : item.priority, overlay?.priority),
      dueDate: field(item.dueDate, overlay?.dueDate),
      progress:
        item.progress !== null
          ? { source: 'tracker', review: 0, doing: 0, ...item.progress }
          : percent === null
            ? { source: 'none' }
            : { source: 'manual', percent },
      lastActivityAt: ObjectivesItems.ago(item.update?.minutes ?? 60 * 24 * 20),
      latestUpdate: ObjectivesItems.latestUpdate(item.update),
      nextTicket:
        item.next === null
          ? null
          : {
              id: `I_${item.id}`,
              title: item.next,
              url: `${repo}/issues/77`,
              priority: 'P1',
            },
      hints: item.hints,
    };
  }

  /** An epic's tasks as Mission Control sends them: open ones first, at most 25, and the epic's own count. */
  static tasks(item: StubObjective, restage?: TaskRestager) {
    const tasks = (item.tasks ?? []).map((task, index) => ({
      id: `I_${item.id}_${String(index)}`,
      title: task.title,
      url:
        task.url ??
        `${repo}/issues/${String((item.firstTaskIssue ?? 100) + index)}`,
      state: task.closed === true ? 'closed' : 'open',
      statusName: StatusStagesRestaging.statusNameOf(task),
      stage: StatusStagesRestaging.stageOf({ task, restage }),
      assignees: task.assignees ?? [],
    }));
    return {
      items: tasks
        .toSorted(
          (left, right) =>
            Number(left.state === 'closed') - Number(right.state === 'closed'),
        )
        .slice(0, maxTasksPerEpic),
      total: tasks.length,
      urls: tasks.map(({ url }) => url),
    };
  }

  /** Tasks with only a title, all open unless `closed`. */
  static tasksNamed(titles: string[], closed = false): StubTask[] {
    return titles.map((title) => ({ title, closed }));
  }

  /** A date in May of next year, so its label always carries the year, the widest form. */
  static nextYearDay(): string {
    return `${String(new Date().getFullYear() + 1)}-05-28`;
  }

  static ago(minutes: number): string {
    return new Date(Date.now() - minutes * 60 * 1000).toISOString();
  }

  private static docsEpics(): StubObjective[] {
    return [
      {
        ...StubObjectiveBase.of('E_guides', 'Rewrite the guides', 20),
        progress: null,
        hints: ['no_recent_activity'],
        firstTaskIssue: 130,
        tasks: ObjectivesItems.tasksNamed([
          'Audit the quickstart',
          'Rewrite the install guide',
          'Add a troubleshooting page',
        ]),
      },
      {
        ...StubObjectiveBase.of('E_reference', 'Refresh API reference', 21),
        dueDate: ObjectivesItems.nextYearDay(),
        progress: { done: 12, total: 12 },
        firstTaskIssue: 140,
        tasks: ObjectivesItems.tasksNamed([
          'Document the objectives endpoint',
          'Document the feed endpoint',
        ]),
      },
      {
        ...StubObjectiveBase.of('E_changelog', 'Publish the changelog', 22),
        progress: { done: 3, total: 5 },
        firstTaskIssue: 150,
        tasks: ObjectivesItems.tasksNamed([
          'Draft the November notes',
          'Link each note to its pull request',
          'Publish to the docs site',
        ]),
      },
      ...DescriptionLengthItems.epics(),
    ];
  }

  private static betaEpics(): StubObjective[] {
    return [
      {
        ...StubObjectiveBase.of('E_invites', 'Invite flow', 30),
        closed: true,
        progress: { done: 4, total: 4 },
        hints: ['all_tickets_closed'],
        firstTaskIssue: 160,
        tasks: ObjectivesItems.tasksNamed(
          [
            'Send the invite email',
            'Accept an invite',
            'Expire old invites',
            'Resend an invite',
          ],
          true,
        ),
      },
    ];
  }

  private static launchEpics(): StubObjective[] {
    return [
      ...ObjectivesItems.activeLaunchEpics(),
      ...ObjectivesItems.finishedLaunchEpics(),
    ];
  }

  private static activeLaunchEpics(): StubObjective[] {
    return [
      {
        ...StubObjectiveBase.of('E_passkeys', 'Sign-in with passkeys', 10),
        priority: 'P1',
        dueDate: '2026-12-04',
        progress: { done: 4, review: 1, doing: 1, total: 6 },
        update: ObjectivesItems.update('grace', 'Hash recovery codes', 45),
        next: 'Rate-limit sign-in attempts',
        tasks: [
          { title: 'Hash recovery codes', closed: true, assignees: ['grace'] },
          {
            title: 'Rate-limit sign-in attempts',
            status: 'In Progress',
            stage: 'doing',
            assignees: ['ada'],
          },
          {
            title: 'Show a passkey nickname',
            status: 'In Review',
            stage: 'review',
          },
        ],
      },
      {
        ...StubObjectiveBase.of('E_billing', 'Billing page', 11),
        dueDate: '2027-01-08',
        dueAfterInitiative: true,
        progress: { done: 0, total: 3 },
        firstTaskIssue: 110,
        tasks: ObjectivesItems.tasksNamed([
          'Pick a payment provider',
          'Model plans and prices',
          'Build the invoice list',
        ]).concat([
          {
            title: 'Add a receipt email',
            closed: true,
            status: 'Won’t Do',
            stage: 'wont_do',
          },
        ]),
        update: ObjectivesItems.update(
          'linus',
          'Pick a payment provider',
          60 * 26,
        ),
        next: 'Pick a payment provider',
      },
      {
        ...StubObjectiveBase.of('E_status', 'Status page', 12),
        progress: null,
        firstTaskIssue: 200,
        tasks: ObjectivesItems.statusChecks(),
      },
    ];
  }

  /** 27 open checks, the last waiting on QA and past the 25 the list shows. */
  private static statusChecks(): StubTask[] {
    const open = Array.from({ length: 26 }, (_, index) => ({
      title: `Status check ${String(index + 1)}`,
    }));
    const inQA: StubTask = {
      title: 'Status check 27',
      status: 'QA',
      stage: 'verification',
    };
    return [...open, inQA];
  }

  /** A done epic with a priority, a parked one, and a done one with no priority, so every kind of row has an example. */
  private static finishedLaunchEpics(): StubObjective[] {
    return [
      {
        ...StubObjectiveBase.of('E_retire', 'Retire the legacy login', 13),
        closed: true,
        priority: 'P2',
        progress: { done: 5, total: 5 },
        tasks: ObjectivesItems.tasksNamed(['Remove the old form'], true),
      },
      {
        ...StubObjectiveBase.of('E_partners', 'Partner portal', 14),
        priority: 'P3',
        progress: { done: 66, review: 12, total: 89 },
      },
      {
        ...StubObjectiveBase.of(
          'E_standards',
          'Onboarding Checklist: Welcome Reminder Emails',
          15,
        ),
        closed: true,
        progress: { done: 66, review: 12, total: 79 },
      },
    ];
  }

  private static update(actor: string, ticket: string, minutes: number) {
    return { kind: 'ticket_closed', actor, ticket, minutes };
  }

  private static latestUpdate(update: StubObjective['update']) {
    if (update === null) return null;
    return {
      kind: update.kind,
      occurredAt: ObjectivesItems.ago(update.minutes),
      actor: update.actor,
      url: `${repo}/issues/70`,
      ticket: { id: 'I_70', title: update.ticket },
    };
  }
}

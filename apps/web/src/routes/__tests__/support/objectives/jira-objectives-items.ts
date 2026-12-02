import {
  jiraConnectionId,
  ObjectivesItems,
  type StubObjective,
} from './objectives-items.ts';

const site = 'https://acme.atlassian.net/browse';

/** What a person follows on Acme's Jira site: the idea IDEA-1 with its epic, and the epic DL-12 that no idea links to. */
export class JiraObjectivesItems {
  static initiatives(): StubObjective[] {
    return [
      JiraObjectivesItems.followed({
        id: '10001',
        title: 'Faster onboarding',
        url: `${site}/IDEA-1`,
        priority: 'P1',
        dueDate: '2026-12-31',
        progress: { done: 1, total: 2 },
        update: {
          kind: 'ticket_closed',
          actor: 'grace',
          ticket: 'Wizard copy',
          minutes: 30,
        },
        next: 'Setup wizard shell',
        epics: [
          JiraObjectivesItems.followed({
            id: '10011',
            title: 'Guided setup',
            url: `${site}/DL-11`,
            priority: 'P2',
            progress: { done: 1, total: 3 },
            tasks: [
              { title: 'Wizard copy', closed: true, url: `${site}/DL-21` },
              { title: 'Setup wizard shell', url: `${site}/DL-20` },
              { title: 'Seed script', url: `${site}/DL-22` },
            ],
          }),
        ],
      }),
      JiraObjectivesItems.followed({
        id: '10012',
        title: 'Standalone epic',
        url: `${site}/DL-12`,
        priority: 'P3',
        progress: { done: 0, total: 1 },
        next: 'Loose child',
        tasks: [{ title: 'Loose child', url: `${site}/DL-23` }],
      }),
    ];
  }

  /** Acme’s Jira site as a connection of the objectives list: read a few minutes ago, with one followed key gone. */
  static connection() {
    return {
      id: jiraConnectionId,
      provider: 'jira',
      accountLogin: 'Ada Example',
      site: 'acme.atlassian.net',
      lastSyncedAt: ObjectivesItems.ago(4),
      lastError: null,
      truncated: false,
      droppedKeys: ['DL-99'],
    };
  }

  /** A followed Jira item as the tracker has it, open and with nothing set until `overrides` says so. */
  private static followed(
    overrides: Pick<StubObjective, 'id' | 'title' | 'url'> &
      Partial<StubObjective>,
  ): StubObjective {
    return {
      provider: 'jira',
      closed: false,
      priority: null,
      dueDate: null,
      progress: null,
      update: null,
      next: null,
      hints: [],
      ...overrides,
    };
  }
}

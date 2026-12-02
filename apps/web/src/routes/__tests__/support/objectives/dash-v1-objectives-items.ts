import type { StubObjective } from './objectives-items.ts';

/** Two initiatives for the “no epics yet” hint: one whose epics are all closed and so out of the list, and one that has never had an epic. */
export class DashV1ObjectivesItems {
  static initiatives(): StubObjective[] {
    return [
      {
        ...DashV1ObjectivesItems.bare('PVT_shipped', 'Shipped release', 1),
        progress: { done: 11, total: 11 },
        hints: ['all_epics_closed'],
        epics: [
          {
            ...DashV1ObjectivesItems.bare('E_shipped', 'Closed epic', 40),
            closed: true,
            progress: { done: 11, total: 11 },
            hints: ['all_tickets_closed'],
          },
        ],
      },
      {
        ...DashV1ObjectivesItems.bare('PVT_fresh', 'Fresh idea', 2),
        epics: [],
      },
    ];
  }

  private static bare(id: string, title: string, issue: number): StubObjective {
    return {
      id,
      title,
      url: `https://github.com/acme-labs/api/issues/${String(issue)}`,
      closed: false,
      priority: null,
      dueDate: null,
      progress: null,
      update: null,
      next: null,
      hints: [],
    };
  }
}

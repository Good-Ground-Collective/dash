import { describe, expect, it } from 'vitest';
import { ObjectiveDetail } from '#lib/objectives/objective-detail.ts';
import { SampleActivity } from './support/sample-activity.ts';
import { SampleObjectives } from './support/sample-objectives.ts';
import { SampleTasks } from './support/sample-tasks.ts';

describe('ObjectiveDetail source', () => {
  it('names a GitHub Project, a Jira idea and a Jira epic from the provider and whether the epic stands alone', () => {
    const project = new ObjectiveDetail({
      objective: SampleObjectives.initiative(),
    });
    const idea = new ObjectiveDetail({
      objective: SampleObjectives.initiative({ provider: 'jira' }),
    });
    const epic = new ObjectiveDetail({
      objective: SampleObjectives.initiative({
        provider: 'jira',
        standalone: true,
      }),
    });

    expect(project.source).toEqual({
      label: 'GitHub Project',
      tracker: 'GitHub',
      linkOut: 'Open on GitHub',
    });
    expect(idea.source).toEqual({
      label: 'Jira idea',
      tracker: 'Jira',
      linkOut: 'Open in Jira',
    });
    expect(epic.source.label).toBe('Jira epic');
  });

  it('calls an epic under an initiative an epic of its tracker', () => {
    expect(
      new ObjectiveDetail({
        objective: SampleObjectives.epic({ provider: 'jira' }),
      }).source.label,
    ).toBe('Jira epic');
    expect(
      new ObjectiveDetail({ objective: SampleObjectives.epic() }).source.label,
    ).toBe('GitHub epic');
  });
});

describe('ObjectiveDetail progress', () => {
  it('sums an initiative’s epics’ tickets instead of counting closed epics', () => {
    const detail = new ObjectiveDetail({
      objective: SampleObjectives.initiative({
        progress: { source: 'tracker', done: 1, review: 0, doing: 0, total: 2 },
        epics: [
          SampleObjectives.epic({
            id: 'E_a',
            progress: SampleTasks.progress({
              done: 3,
              review: 1,
              doing: 2,
              total: 10,
            }),
          }),
          SampleObjectives.epic({
            id: 'E_b',
            progress: SampleTasks.progress({ done: 4, total: 8 }),
          }),
        ],
      }),
    });

    expect(detail.progress?.label).toBe('7 of 18 done');
    expect(
      detail.progress?.segments.map(({ stage, count }) => [stage, count]),
    ).toEqual([
      ['done', 7],
      ['review', 1],
      ['doing', 2],
      ['open', 8],
    ]);
    expect(
      detail.progress?.segments.reduce((sum, { percent }) => sum + percent, 0),
    ).toBeCloseTo(100);
  });

  it('uses an epic’s own ticket counts and leaves out stages with nothing in them', () => {
    const detail = new ObjectiveDetail({
      objective: SampleObjectives.epic({
        progress: SampleTasks.progress({ done: 3, total: 5 }),
      }),
    });

    expect(detail.progress?.label).toBe('3 of 5 done');
    expect(detail.progress?.segments.map(({ stage }) => stage)).toEqual([
      'done',
      'open',
    ]);
  });
});

describe('ObjectiveDetail progress set by hand', () => {
  it('keeps a percent set in Dash as set, and shows no bar for an empty objective', () => {
    const manual = new ObjectiveDetail({
      objective: SampleObjectives.initiative({
        progress: { source: 'manual', percent: 40 },
      }),
    });
    const empty = new ObjectiveDetail({
      objective: SampleObjectives.initiative({
        progress: { source: 'none' },
      }),
    });

    expect(manual.progress).toEqual({
      label: '40%',
      segments: [{ stage: 'done', count: 0, percent: 40 }],
      fromDash: true,
    });
    expect(empty.progress).toBeNull();
  });
});

describe('ObjectiveDetail work', () => {
  it('groups tickets as In review, In progress, To do and Done, counting won’t do as done', () => {
    const detail = new ObjectiveDetail({
      objective: SampleObjectives.epic({
        tasks: SampleTasks.list([
          SampleTasks.ticket(1, 'todo'),
          SampleTasks.ticket(2, 'wont_do'),
          SampleTasks.ticket(3, 'review'),
          SampleTasks.ticket(4, 'doing'),
          SampleTasks.ticket(5, 'done'),
        ]),
      }),
    });

    expect(detail.groups.map(({ title, count }) => [title, count])).toEqual([
      ['In review', 1],
      ['In progress', 1],
      ['To do', 1],
      ['Done', 2],
    ]);
    expect(detail.groups[3]?.visible.map(({ title }) => title)).toEqual([
      'Ticket 2',
      'Ticket 5',
    ]);
    expect(detail.groups[0]?.visible[0]).toEqual({
      id: 'I_3',
      title: 'Ticket 3',
      href: 'https://github.com/acme-labs/api/issues/3',
      stateLabel: 'review',
      assignee: null,
    });
  });
});

describe('ObjectiveDetail work across epics', () => {
  it('collapses a group past five tickets behind the rest', () => {
    const detail = new ObjectiveDetail({
      objective: SampleObjectives.epic({
        tasks: SampleTasks.list(
          Array.from({ length: 8 }, (_, i) => SampleTasks.ticket(i, 'todo')),
        ),
      }),
    });

    const [group] = detail.groups;
    expect(group?.count).toBe(8);
    expect(group?.visible).toHaveLength(5);
    expect(group?.collapsed).toHaveLength(3);
  });

  it('gathers an initiative’s tickets from its epics and its own tasks, and counts what Mission Control capped', () => {
    const detail = new ObjectiveDetail({
      objective: SampleObjectives.initiative({
        tasks: SampleTasks.list([SampleTasks.ticket(1, 'doing')], 1),
        epics: [
          SampleObjectives.epic({
            id: 'E_a',
            tasks: SampleTasks.list(
              [SampleTasks.ticket(2, 'doing'), SampleTasks.ticket(3, 'todo')],
              30,
            ),
          }),
          SampleObjectives.epic({
            id: 'E_b',
            tasks: SampleTasks.list([SampleTasks.ticket(4, 'review')], 1),
          }),
        ],
      }),
    });

    expect(detail.groups.map(({ key, count }) => [key, count])).toEqual([
      ['review', 1],
      ['doing', 2],
      ['todo', 1],
    ]);
    expect(detail.hiddenCount).toBe(28);
  });

  it('keeps a standalone epic’s tasks, which sit on the initiative entry', () => {
    const detail = new ObjectiveDetail({
      objective: SampleObjectives.initiative({
        provider: 'jira',
        standalone: true,
        epics: [],
        tasks: SampleTasks.list([
          SampleTasks.ticket(1, 'todo'),
          SampleTasks.ticket(2, 'done'),
        ]),
      }),
    });

    expect(detail.groups.map(({ key }) => key)).toEqual(['todo', 'done']);
    expect(detail.hiddenCount).toBe(0);
  });
});

describe('ObjectiveDetail activity', () => {
  it('has no artifacts and nothing waiting until the agents publish or ask', () => {
    const detail = new ObjectiveDetail({ objective: SampleObjectives.epic() });

    expect(detail.artifacts).toEqual([]);
    expect(detail.waiting).toEqual([]);
    expect(detail.artifactsHeading).toEqual({
      count: 0,
      summary: '0 · no open comments',
    });
  });

  it('words the artifacts and the questions waiting from what the agents sent', () => {
    const detail = new ObjectiveDetail({
      objective: SampleObjectives.epic(),
      activity: SampleActivity.of(),
    });

    expect(detail.artifacts.map(({ title }) => title)).toEqual([
      'Settings page',
      'Empty states',
    ]);
    expect(detail.waiting.map(({ question }) => question)).toEqual([
      'Tabs or sections?',
    ]);
    expect(detail.artifactsHeading.summary).toBe('2 · 3 open comments');
  });
});

describe('ObjectiveDetail.find', () => {
  const initiatives = [
    SampleObjectives.initiative({
      id: 'PVT_1',
      epics: [SampleObjectives.epic({ id: 'E_shared', title: 'First' })],
    }),
    SampleObjectives.initiative({
      id: 'PVT_2',
      epics: [SampleObjectives.epic({ id: 'E_shared', title: 'Second' })],
    }),
  ];

  it('finds an initiative by its id', () => {
    expect(ObjectiveDetail.find({ initiatives, id: 'PVT_2' })?.id).toBe(
      'PVT_2',
    );
  });

  it('takes the first epic when several initiatives hold it, and nothing for an unknown id', () => {
    expect(ObjectiveDetail.find({ initiatives, id: 'E_shared' })?.title).toBe(
      'First',
    );
    expect(ObjectiveDetail.find({ initiatives, id: 'nope' })).toBeNull();
  });
});

const engineer = {
  name: 'Grace Hopper',
  avatarUrl: 'https://avatars.example.test/grace.png',
  source: 'jira-epic',
  inherited: false,
} as const;

describe('ObjectiveDetail profile', () => {
  const objective = SampleObjectives.epic();

  it('carries the stored engineer and description to the page', () => {
    const detail = new ObjectiveDetail({
      objective,
      profile: { description: 'Why', engineer },
    });

    expect(detail.engineer?.name).toBe('Grace Hopper');
    expect(detail.description).toBe('Why');
  });

  it('treats an omitted profile as unread, showing neither engineer nor description', () => {
    const detail = new ObjectiveDetail({ objective });

    expect(detail.profileRead).toBe(false);
    expect(detail.engineer).toBeNull();
    expect(detail.description).toBeNull();
  });

  it('treats a failed detail read as unread, showing neither engineer nor description', () => {
    const detail = new ObjectiveDetail({ objective, profile: null });

    expect(detail.profileRead).toBe(false);
    expect(detail.engineer).toBeNull();
    expect(detail.description).toBeNull();
  });

  it('treats a read with no engineer as read, so the header says No engineer', () => {
    const detail = new ObjectiveDetail({
      objective,
      profile: { description: null, engineer: null },
    });

    expect(detail.profileRead).toBe(true);
    expect(detail.engineer).toBeNull();
  });
});

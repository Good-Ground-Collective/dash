import { z } from 'zod';

import type { GithubJson } from '#src/__tests__/support/fake-github.ts';
import {
  FakeGithubGraphql,
  type GraphqlVariables,
} from '#src/__tests__/support/fake-github-graphql.ts';
import { TrackerNodes } from '#src/__tests__/support/tracker-nodes.ts';

const {
  project,
  projects,
  epicItem,
  epics,
  ticket,
  userItems,
  itemReference,
  epicIssue,
  projectIssues,
} = TrackerNodes;

const avatar = 'https://avatars.githubusercontent.com/u/1?s=48';

/** Fake GitHubs for the task tracker: organisations with Projects, epics and sub-issues. */
export class TrackerGithub {
  /** One open Project, `PVT_1`, holding `items`. */
  static withEpics(items: GithubJson[]): FakeGithubGraphql {
    return TrackerGithub.servingTickets({
      github: new FakeGithubGraphql()
        .on({
          operation: 'DashProjectsById',
          reply: () => projects({ nodes: [project({ number: 1 })] }),
        })
        .on({
          operation: 'DashProjectEpics',
          reply: () => epics({ nodes: items }),
        }),
      items: () => items,
    });
  }

  /** One open Project, `PVT_1`, with the given readme and short description and no epics. */
  static withProjectTexts(props: {
    readme: string;
    shortDescription: string;
  }): FakeGithubGraphql {
    return TrackerGithub.servingTickets({
      github: new FakeGithubGraphql()
        .on({
          operation: 'DashProjectsById',
          reply: () => projects({ nodes: [project({ number: 1, ...props })] }),
        })
        .on({
          operation: 'DashProjectEpics',
          reply: () => epics({ nodes: [] }),
        }),
      items: () => [],
    });
  }

  /**
   * One epic with one ticket, answered the way GitHub answers `assignees(first: N)`: the ticket
   * lists at most as many of `assignees` as the details query asked for, none when it doesn't ask.
   */
  static withTicketAssignees(assignees: string[]): FakeGithubGraphql {
    const items = [
      epicItem({
        number: 10,
        tickets: [ticket({ number: 11, assignees })],
      }),
    ];
    const github = new FakeGithubGraphql()
      .on({
        operation: 'DashProjectsById',
        reply: () => projects({ nodes: [project({ number: 1 })] }),
      })
      .on({
        operation: 'DashProjectEpics',
        reply: () => epics({ nodes: items }),
      });
    return github.on({
      operation: 'DashTicketDetails',
      reply: ({ variables }) => {
        const asked = /assignees\(first: (?<limit>\d+)\)/u.exec(
          github.documents.get('DashTicketDetails') ?? '',
        )?.groups?.['limit'];
        return TrackerNodes.ticketDetails({
          items,
          ids: TrackerGithub.idsOf(variables),
          assigneeLimit: Number(asked ?? 0),
        });
      },
    });
  }

  /** One Project whose epics come one a page, for as many pages as GitHub is asked for. */
  static endlessEpics(): FakeGithubGraphql {
    return TrackerGithub.servingTickets({
      github: new FakeGithubGraphql()
        .on({
          operation: 'DashProjectsById',
          reply: () => projects({ nodes: [project({ number: 1 })] }),
        })
        .on({
          operation: 'DashProjectEpics',
          reply: ({ variables }) => {
            const page = Number(variables['after'] ?? 0) + 1;
            return epics({
              nodes: [epicItem({ number: page })],
              endCursor: String(page),
            });
          },
        }),
      items: () => [],
    });
  }

  /**
   * Ada's open Project 1, read in two halves. Her token lists the Projects and the items:
   * epic 10 (Priority `P2 - Soon`, Target date 2026-12-15), epic 20 (a `p3` label only), an
   * item GitHub redacts because the token can't see its repository, a pull request and an
   * issue labelled `bug`. The installation answers the issue lookup with epic 10 and its two
   * tickets, epic 20, the `bug` issue and null for epic 40, which the App can't see. `body` is
   * the body of epic 10 and of its ticket 12.
   */
  static personal(props: { body?: string } = {}): FakeGithubGraphql {
    const body = props.body ?? 'Personal body';
    return TrackerGithub.servingTickets({
      github: TrackerGithub.personalProjects(body),
      items: () =>
        TrackerGithub.personalIssues(body).map((content) => ({ content })),
    });
  }

  /**
   * Acme's open Project 1 (target date 2026-12-31) and closed Project 2. Project 1 holds epic
   * 10 (Priority `P2 - Soon`, Target date 2026-12-15, two tickets), epic 20 (only a `p3`
   * label, Target date 2027-01-31), an issue labelled `bug`, an issue the App can't see and a
   * draft. Project 2 holds epic 20 again, with Priority P1 and Target date 2026-12-20.
   * `reversed` has GitHub list Project 2 first.
   */
  static organisation(props: { reversed?: boolean } = {}): FakeGithubGraphql {
    const nodes = [
      project({
        number: 1,
        targetDate: '2026-12-31',
        readme: 'The readme',
        shortDescription: 'The short description',
      }),
      project({ number: 2, closed: true, shortDescription: 'Only short' }),
    ];
    return TrackerGithub.servingTickets({
      github: new FakeGithubGraphql()
        .on({
          operation: 'DashProjectsById',
          reply: () =>
            projects({
              nodes: props.reversed === true ? nodes.toReversed() : nodes,
            }),
        })
        .on({
          operation: 'DashProjectEpics',
          reply: ({ variables }) =>
            epics({
              nodes:
                variables['projectId'] === 'PVT_1'
                  ? TrackerGithub.firstProjectItems()
                  : TrackerGithub.secondProjectItems(),
            }),
        }),
      items: () => [
        ...TrackerGithub.firstProjectItems(),
        ...TrackerGithub.secondProjectItems(),
      ],
    });
  }

  /** `github` with details queries, mapped or not, that answer for the tickets of `items`. */
  static servingTickets(props: {
    github: FakeGithubGraphql;
    items: () => GithubJson[];
  }): FakeGithubGraphql {
    const reply = ({ variables }: { variables: GraphqlVariables }) =>
      TrackerNodes.ticketDetails({
        items: props.items(),
        ids: TrackerGithub.idsOf(variables),
      });
    return props.github
      .on({ operation: 'DashTicketDetails', reply })
      .on({ operation: 'DashMappedTicketDetails', reply });
  }

  private static personalProjects(body: string): FakeGithubGraphql {
    return new FakeGithubGraphql()
      .on({
        operation: 'DashProjectsById',
        reply: () => projects({ nodes: [project({ number: 1 })] }),
      })
      .on({
        operation: 'DashUserProjectItems',
        reply: () =>
          userItems({
            nodes: [
              itemReference({
                number: 10,
                priority: 'P2 - Soon',
                targetDate: '2026-12-15',
              }),
              itemReference({ number: 20, targetDate: '2027-01-31' }),
              itemReference({ type: 'REDACTED' }),
              itemReference({ type: 'PULL_REQUEST' }),
              itemReference({ number: 30 }),
              itemReference({ number: 40 }),
            ],
          }),
      })
      .on({
        operation: 'DashProjectIssues',
        reply: () =>
          projectIssues({ nodes: TrackerGithub.personalIssues(body) }),
      });
  }

  private static personalIssues(body: string): (GithubJson | null)[] {
    return [
      epicIssue({
        number: 10,
        labels: ['epic', 'P1'],
        body,
        assignees: [{ login: 'ada', name: 'Ada Lovelace', avatarUrl: avatar }],
        tickets: [
          ticket({ number: 12, labels: ['P1'], body }),
          ticket({ number: 11, state: 'CLOSED' }),
        ],
      }),
      epicIssue({ number: 20, labels: ['Epic', 'p3'] }),
      epicIssue({ number: 30, labels: ['bug'] }),
      null,
    ];
  }

  private static idsOf(variables: GraphqlVariables): string[] {
    return z.array(z.string()).catch([]).parse(variables['ids']);
  }

  private static secondProjectItems(): GithubJson[] {
    return [epicItem({ number: 20, priority: 'P1', targetDate: '2026-12-20' })];
  }

  private static firstProjectItems(): GithubJson[] {
    return [
      epicItem({
        number: 10,
        priority: 'P2 - Soon',
        targetDate: '2026-12-15',
        labels: ['epic', 'P1'],
        body: 'Epic body',
        assignees: [
          { login: 'ada', name: 'Ada Lovelace', avatarUrl: avatar },
          { login: 'grace' },
        ],
        tickets: [
          ticket({ number: 12, labels: ['P1'] }),
          ticket({ number: 11, state: 'CLOSED' }),
        ],
      }),
      epicItem({
        number: 20,
        targetDate: '2027-01-31',
        labels: ['Epic', 'p3'],
        body: 'x'.repeat(20001),
        assignees: [{ login: 'grace', name: '', avatarUrl: 'not a url' }],
      }),
      epicItem({ number: 30, labels: ['bug'] }),
      { priority: null, targetDate: null, content: null },
      {
        priority: null,
        targetDate: null,
        content: { __typename: 'DraftIssue' },
      },
    ];
  }
}

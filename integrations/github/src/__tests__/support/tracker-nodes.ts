import { z } from 'zod';

import type { EpicIssueProps } from '#src/__tests__/support/epic-nodes/epic-issue-props.ts';
import {
  type ProjectItemStatus,
  TrackerStatusNodes,
} from '#src/__tests__/support/tracker-status-nodes.ts';
import type {
  GithubBody,
  GithubJson,
} from '#src/__tests__/support/fake-github.ts';

const updatedAt = '2026-11-20T09:00:00Z';

/** GraphQL nodes as GitHub returns them for the task tracker's queries. */
export class TrackerNodes {
  static project(props: {
    number: number;
    closed?: boolean;
    targetDate?: string | null;
    readme?: string | null;
    shortDescription?: string | null;
    url?: string;
  }): GithubBody {
    return {
      id: `PVT_${props.number}`,
      number: props.number,
      title: `Initiative ${props.number}`,
      url: props.url ?? `https://github.com/orgs/acme/projects/${props.number}`,
      closed: props.closed ?? false,
      updatedAt,
      readme: props.readme ?? null,
      shortDescription: props.shortDescription ?? null,
      statusUpdates: {
        nodes:
          props.targetDate === undefined || props.targetDate === null
            ? []
            : [{ targetDate: props.targetDate }],
      },
    };
  }

  /** GitHub's `rateLimit` field, with plenty of the hour left unless `remaining` says otherwise. */
  static rateLimit(
    props: { cost?: number | undefined; remaining?: number | undefined } = {},
  ): GithubBody {
    return {
      cost: props.cost ?? 1,
      remaining: props.remaining ?? 4900,
      resetAt: '2026-11-29T13:00:00Z',
    };
  }

  /** What `nodes(ids:)` answers for the followed Projects, whichever ids were asked. */
  static projects(props: {
    nodes: (GithubJson | null)[];
    remaining?: number;
  }): GithubBody {
    return {
      data: {
        rateLimit: TrackerNodes.rateLimit({ remaining: props.remaining }),
        nodes: props.nodes,
      },
    };
  }

  static ticket(props: {
    number: number;
    state?: 'OPEN' | 'CLOSED';
    stateReason?: 'COMPLETED' | 'NOT_PLANNED' | 'DUPLICATE';
    projectStatus?: ProjectItemStatus;
    labels?: string[];
    repositoryOwner?: string;
    updatedAt?: string;
    comment?: string;
    mergedAt?: string;
    assignees?: string[];
    blockedBy?: (string | null)[];
    body?: string;
  }): GithubBody {
    const closed = props.state === 'CLOSED';
    return {
      ...TrackerNodes.issue({ ...props, labels: props.labels ?? [] }),
      stateReason: closed ? (props.stateReason ?? 'COMPLETED') : null,
      closedAt: closed ? '2026-11-21T10:00:00Z' : null,
      body: props.body ?? null,
      projectItems: TrackerStatusNodes.projectItems(props.projectStatus),
      assignees: {
        nodes: (props.assignees ?? []).map((login) => ({ login })),
      },
      comments: {
        nodes:
          props.comment === undefined
            ? []
            : [
                {
                  url: `https://github.com/acme/app/issues/${props.number}#comment`,
                  createdAt: props.comment,
                  author: { login: 'grace' },
                },
              ],
      },
      closedByPullRequestsReferences: {
        nodes:
          props.mergedAt === undefined
            ? []
            : [
                {
                  url: 'https://github.com/acme/app/pull/90',
                  mergedAt: null,
                  author: { login: 'ada' },
                },
                {
                  url: 'https://github.com/acme/app/pull/91',
                  mergedAt: props.mergedAt,
                  author: { login: 'ada' },
                },
              ],
      },
      blockedBy: {
        nodes: (props.blockedBy ?? []).map((id) =>
          id === null ? null : { id },
        ),
      },
    };
  }

  /** A Project item for an epic issue, with its Priority and Target date when set. */
  static epicItem(
    props: EpicIssueProps & {
      priority?: string | null;
      status?: string | null;
      targetDate?: string | null;
    },
  ): GithubBody {
    return {
      status: TrackerStatusNodes.field(props.status),
      priority:
        props.priority === undefined || props.priority === null
          ? null
          : { name: props.priority },
      targetDate:
        props.targetDate === undefined || props.targetDate === null
          ? null
          : { date: props.targetDate },
      content: TrackerNodes.epicIssue(props),
    };
  }

  /** An issue with its sub-issues, as GitHub answers for an item's content or a `nodes(ids:)` lookup. */
  static epicIssue(props: EpicIssueProps): GithubBody {
    const tickets = props.tickets ?? [];
    return {
      __typename: 'Issue',
      ...TrackerNodes.issue({
        number: props.number,
        labels: props.labels ?? ['epic'],
        state: props.state,
        repositoryOwner: props.repositoryOwner,
      }),
      stateReason:
        props.state === 'CLOSED' ? (props.stateReason ?? 'COMPLETED') : null,
      closedAt: props.state === 'CLOSED' ? '2026-11-22T10:00:00Z' : null,
      body: props.body ?? null,
      assignees: {
        nodes: (props.assignees ?? []).map((assignee) => ({ ...assignee })),
      },
      subIssues: {
        totalCount: props.ticketCount ?? tickets.length,
        nodes: tickets,
      },
    };
  }

  /**
   * What the details query answers for the tickets of `items`, the ids asked for in order, and
   * `null` for an id no ticket has. `assigneeLimit` cuts each ticket's assignees the way
   * `assignees(first: N)` does.
   */
  static ticketDetails(props: {
    items: readonly GithubJson[];
    ids: readonly string[];
    assigneeLimit?: number;
  }): GithubBody {
    const tickets = props.items.flatMap((item) => {
      const content = TrackerNodes.record(TrackerNodes.record(item)['content']);
      const subIssues = TrackerNodes.record(content['subIssues']);
      const nodes = subIssues['nodes'];
      return Array.isArray(nodes) ? nodes.map(TrackerNodes.record) : [];
    });
    return {
      data: {
        rateLimit: TrackerNodes.rateLimit(),
        nodes: props.ids.map((id) => {
          const ticket = tickets.find((candidate) => candidate['id'] === id);
          if (ticket === undefined) {
            return null;
          }
          const assignees = TrackerNodes.record(ticket['assignees']);
          const listed = Array.isArray(assignees['nodes'])
            ? assignees['nodes'].slice(
                0,
                props.assigneeLimit ?? Number.POSITIVE_INFINITY,
              )
            : [];
          return {
            id,
            body: ticket['body'] ?? null,
            labels: ticket['labels'] ?? null,
            projectItems: ticket['projectItems'] ?? null,
            assignees: { nodes: listed },
            comments: ticket['comments'] ?? null,
            closedByPullRequestsReferences:
              ticket['closedByPullRequestsReferences'] ?? null,
            blockedBy: ticket['blockedBy'] ?? null,
          };
        }),
      },
    };
  }

  /** A Project item as a personal token reads it: the fields and the issue's node id, or `REDACTED` with no content when the token can't see the repository. */
  static itemReference(props: {
    number?: number;
    priority?: string | null;
    status?: string | null;
    targetDate?: string | null;
    type?: 'ISSUE' | 'PULL_REQUEST' | 'DRAFT_ISSUE' | 'REDACTED';
  }): GithubBody {
    const type = props.type ?? 'ISSUE';
    const visible = type === 'ISSUE' && props.number !== undefined;
    return {
      type,
      status: TrackerStatusNodes.field(props.status),
      priority:
        props.priority === undefined || props.priority === null
          ? null
          : { name: props.priority },
      targetDate:
        props.targetDate === undefined || props.targetDate === null
          ? null
          : { date: props.targetDate },
      content: visible
        ? { __typename: 'Issue', id: `I_${String(props.number)}` }
        : null,
    };
  }

  static userItems(props: {
    nodes: GithubJson[];
    endCursor?: string | null;
    remaining?: number;
  }): GithubBody {
    return TrackerNodes.epics(props);
  }

  static projectIssues(props: {
    nodes: (GithubJson | null)[];
    remaining?: number;
  }): GithubBody {
    return {
      data: {
        rateLimit: TrackerNodes.rateLimit({ remaining: props.remaining }),
        nodes: props.nodes,
      },
    };
  }

  static epics(props: {
    nodes: GithubJson[];
    endCursor?: string | null;
    cost?: number;
    remaining?: number;
  }): GithubBody {
    const endCursor = props.endCursor ?? null;
    return {
      data: {
        rateLimit: TrackerNodes.rateLimit({
          cost: props.cost,
          remaining: props.remaining,
        }),
        node: {
          items: {
            pageInfo: { hasNextPage: endCursor !== null, endCursor },
            nodes: props.nodes,
          },
        },
      },
    };
  }

  private static record(value: GithubJson | undefined): GithubBody {
    const parsed = z.record(z.string(), z.json()).safeParse(value);
    return parsed.success ? parsed.data : {};
  }

  private static issue(props: {
    number: number;
    labels: string[];
    state?: 'OPEN' | 'CLOSED' | undefined;
    updatedAt?: string | undefined;
    repositoryOwner?: string | undefined;
  }): GithubBody {
    return {
      ...(props.repositoryOwner !== undefined && {
        repository: { owner: { login: props.repositoryOwner } },
      }),
      id: `I_${props.number}`,
      number: props.number,
      title: `Issue ${props.number}`,
      url: `https://github.com/acme/app/issues/${props.number}`,
      state: props.state ?? 'OPEN',
      updatedAt: props.updatedAt ?? updatedAt,
      labels: { nodes: props.labels.map((name) => ({ name })) },
    };
  }
}

import {
  type Epic,
  type TaskTracker,
  type Ticket,
  type TicketActivity,
  TrackerAccountUnsupportedError,
  TrackerRateLimitedError,
  type TrackerQuery,
  trackerQuerySchema,
  type TrackerSnapshot,
} from '@dash/integrations-core';
import { z } from 'zod';

import { githubAppConfigSchema } from '#src/contracts/github-app-config.ts';
import type { GithubRequest } from '#src/contracts/github-request.ts';
import {
  githubTrackerQueries,
  ticketDetailsBatchSize,
} from '#src/contracts/github-tracker-queries.ts';
import { GithubTrackerRecords } from '#src/contracts/github-tracker-records.ts';
import {
  type GithubEpicIssue,
  githubEpicsDataSchema,
  githubNoTicketDetail,
  type GithubProject,
  githubProjectsDataSchema,
  type GithubTicketDetail,
  githubTicketDetailsDataSchema,
  type GithubTicketNode,
} from '#src/contracts/github-tracker-response.ts';
import { GithubRateLimitedError } from '#src/errors.ts';
import {
  AppGithubGraphql,
  type GithubGraphql,
  type GraphqlCall,
} from '#src/services/github-graphql/github-graphql.ts';
import { GithubReadBudget } from '#src/services/github-task-tracker/github-read-budget.ts';

const maxProjects = 10;
const epicPageSize = 50;
const maxEpicPages = 2;
const maxTicketsPerEpic = 50;
const epicFilter = 'label:epic';

const githubTaskTrackerPropsSchema = githubAppConfigSchema
  .pick({ appId: true, privateKey: true })
  .extend({
    request: z.custom<GithubRequest>((value) => value instanceof Function),
  });

const githubTrackerQuerySchema = trackerQuerySchema.extend({
  account: z.object({
    login: z
      .string()
      .regex(/^[A-Za-z\d](?:[A-Za-z\d-]{0,38})$/u, 'Expected a GitHub login'),
    kind: z.enum(['organization', 'user']),
  }),
});

/** Whether an epic's priority came from a Project's Priority field or its `P1`–`P3` label. */
type PrioritySource = 'field' | 'label';

/** A sub-issue as its epic lists it, before the details query has added its labels, assignees and activity. */
interface FoundTicket {
  node: GithubTicketNode;
  epicId: string;
  position: number;
}

interface ReadEpics {
  epics: Map<string, Epic>;
  prioritySources: Map<string, PrioritySource>;
  found: Map<string, FoundTicket>;
  budget: GithubReadBudget;
  truncated: boolean;
}

/**
 * Reads an organisation's Projects as initiatives, the `epic`-labelled issues in each as
 * epics and their sub-issues, in order, as tickets, with an installation token. At most
 * `maxProjects` Projects (most recently updated first), `epicPageSize × maxEpicPages` epics
 * a Project and `maxTicketsPerEpic` tickets an epic, so a read sends at most 21 epic queries
 * and one details query for every hundred tickets found.
 *
 * Every answer carries GitHub's `rateLimit`. A read stops with `TrackerRateLimitedError` when
 * GitHub refuses it or leaves too little of the installation's hour to send another query,
 * and a finished read that left too little says when to read again. GitHub gives apps no
 * access to Projects a personal account owns.
 */
export class GithubTaskTracker implements TaskTracker {
  private readonly graphql: GithubGraphql;

  constructor(props: z.input<typeof githubTaskTrackerPropsSchema>) {
    this.graphql = new AppGithubGraphql(
      githubTaskTrackerPropsSchema.parse(props),
    );
  }

  async read(query: TrackerQuery): Promise<TrackerSnapshot> {
    const parsed = githubTrackerQuerySchema.parse(query);
    if (parsed.account.kind !== 'organization') {
      throw new TrackerAccountUnsupportedError({
        provider: 'github',
        accountKind: parsed.account.kind,
      });
    }

    try {
      return await this.readOrganisation(parsed);
    } catch (thrown) {
      if (thrown instanceof GithubRateLimitedError) {
        throw new TrackerRateLimitedError({
          provider: 'github',
          resetAt: thrown.resetAt,
          cause: thrown,
        });
      }
      throw thrown;
    }
  }

  private async readOrganisation(
    query: z.output<typeof githubTrackerQuerySchema>,
  ): Promise<TrackerSnapshot> {
    const graphql = await this.graphql.forInstallation(query.installationId);
    const budget = new GithubReadBudget();

    const data = githubProjectsDataSchema.parse(
      await graphql({
        query: githubTrackerQueries.projects,
        variables: { login: query.account.login, first: maxProjects },
      }),
    );
    budget.record(data.rateLimit);
    const projects = data.organization?.projectsV2.nodes ?? [];
    const read: ReadEpics = {
      epics: new Map(),
      prioritySources: new Map(),
      found: new Map(),
      budget,
      truncated: data.organization?.projectsV2.pageInfo.hasNextPage ?? false,
    };
    const projectEpics = new Map<string, Epic[]>();
    for (const project of projects) {
      projectEpics.set(
        project.id,
        await GithubTaskTracker.readEpics({ graphql, project, read }),
      );
    }
    const { tickets, activity } = await GithubTaskTracker.readTickets({
      graphql,
      read,
    });

    return {
      initiatives: projects.map((project) =>
        GithubTrackerRecords.initiative({
          project,
          epics: projectEpics.get(project.id) ?? [],
        }),
      ),
      epics: [...read.epics.values()],
      tickets,
      activity,
      truncated: read.truncated,
      ...budget.report(),
    };
  }

  /** One Project's epics, merged into `read`: an epic already read in another Project gains this one as an initiative. */
  private static async readEpics(props: {
    graphql: GraphqlCall;
    project: GithubProject;
    read: ReadEpics;
  }): Promise<Epic[]> {
    const { graphql, project, read } = props;
    const found: Epic[] = [];
    let after: string | null = null;

    for (let page = 0; page < maxEpicPages; page += 1) {
      read.budget.assertRoom();
      const data = githubEpicsDataSchema.parse(
        await graphql({
          query: githubTrackerQueries.epics,
          variables: {
            projectId: project.id,
            first: epicPageSize,
            after,
            filter: epicFilter,
            tickets: maxTicketsPerEpic,
          },
        }),
      );
      read.budget.record(data.rateLimit);
      const items = data.node?.items;
      for (const item of items?.nodes ?? []) {
        const issue = item.content;
        if (issue !== null && issue.labels.epic) {
          if (!read.epics.has(issue.id)) {
            GithubTaskTracker.collectTickets({ read, issue });
          }
          found.push(
            GithubTaskTracker.merge({
              read,
              epic: GithubTrackerRecords.epic({
                item,
                issue,
                initiativeId: project.id,
              }),
              prioritySource: item.priority === null ? 'label' : 'field',
            }),
          );
        }
      }

      after = items?.pageInfo.endCursor ?? null;
      if (items?.pageInfo.hasNextPage !== true || after === null) {
        return found;
      }
    }
    read.truncated = true;
    return found;
  }

  /** Keeps the earliest Target date and the first Priority field read, and lets a Priority field replace a label fallback from an earlier Project. */
  private static merge(props: {
    read: ReadEpics;
    epic: Epic;
    prioritySource: PrioritySource;
  }): Epic {
    const { read, epic, prioritySource } = props;
    const known = read.epics.get(epic.externalId);
    const keepsPriority =
      known !== undefined &&
      (read.prioritySources.get(epic.externalId) === 'field' ||
        prioritySource === 'label');
    const merged: Epic =
      known === undefined
        ? epic
        : {
            ...known,
            priority: keepsPriority
              ? (known.priority ?? epic.priority)
              : epic.priority,
            dueDate: GithubTaskTracker.earliest(known.dueDate, epic.dueDate),
            initiativeIds: [
              ...new Set([...known.initiativeIds, ...epic.initiativeIds]),
            ],
          };
    if (!keepsPriority) {
      read.prioritySources.set(epic.externalId, prioritySource);
    }
    read.epics.set(merged.externalId, merged);
    return merged;
  }

  private static earliest(
    left: string | null,
    right: string | null,
  ): string | null {
    if (left === null || right === null) {
      return left ?? right;
    }
    return left < right ? left : right;
  }

  private static collectTickets(props: {
    read: ReadEpics;
    issue: GithubEpicIssue;
  }): void {
    const { read, issue } = props;
    for (const [position, node] of issue.subIssues.nodes.entries()) {
      read.found.set(node.id, { node, epicId: issue.id, position });
    }
    if (issue.subIssues.totalCount > issue.subIssues.nodes.length) {
      read.truncated = true;
    }
  }

  /** Each ticket found, with the labels, assignees and activity the details query adds, asked for `ticketDetailsBatchSize` at a time. */
  private static async readTickets(props: {
    graphql: GraphqlCall;
    read: ReadEpics;
  }): Promise<{ tickets: Ticket[]; activity: TicketActivity[] }> {
    const { graphql, read } = props;
    const ids = [...read.found.keys()];
    const details = new Map<string, GithubTicketDetail>();

    for (let start = 0; start < ids.length; start += ticketDetailsBatchSize) {
      read.budget.assertRoom();
      const data = githubTicketDetailsDataSchema.parse(
        await graphql({
          query: githubTrackerQueries.ticketDetails,
          variables: { ids: ids.slice(start, start + ticketDetailsBatchSize) },
        }),
      );
      read.budget.record(data.rateLimit);
      for (const detail of data.nodes) {
        if (detail !== null) {
          details.set(detail.id, detail);
        }
      }
    }

    const tickets: Ticket[] = [];
    const activity: TicketActivity[] = [];
    for (const [id, { node, epicId, position }] of read.found) {
      const detail = details.get(id) ?? githubNoTicketDetail;
      tickets.push(
        GithubTrackerRecords.ticket({ node, detail, epicId, position }),
      );
      activity.push(...GithubTrackerRecords.activity({ node, detail }));
    }
    return { tickets, activity };
  }
}

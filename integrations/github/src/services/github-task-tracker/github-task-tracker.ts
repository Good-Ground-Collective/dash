import {
  type Epic,
  maxFollowedProjects,
  type TaskTracker,
  TrackerAccountUnsupportedError,
  type TrackerQuery,
  trackerQuerySchema,
  type TrackerSnapshot,
} from '@dash/integrations-core';
import { z } from 'zod';

import { githubAppConfigSchema } from '#src/contracts/github-app-config.ts';
import type { GithubRequest } from '#src/contracts/github-request.ts';
import { GithubFieldMapping } from '#src/contracts/github-ticket-fields/github-field-mapping.ts';
import { GithubTrackerRecords } from '#src/contracts/github-tracker-records.ts';
import {
  type GithubEpicIssue,
  type GithubProject,
} from '#src/contracts/github-tracker-response.ts';
import {
  AppGithubGraphql,
  type GithubGraphql,
  type GraphqlCall,
} from '#src/services/github-graphql/github-graphql.ts';
import { GithubReadBudget } from '#src/services/github-read-budget/github-read-budget.ts';
import {
  PersonalProjectsTokenGraphql,
  type ProjectsTokenGraphql,
} from '#src/services/github-graphql/projects-token-graphql.ts';
import {
  type EpicPages,
  InstallationGithubEpicPages,
  PersonalGithubEpicPages,
} from '#src/services/github-task-tracker/github-epic-pages.ts';
import { GithubFollowedProjects } from '#src/services/github-task-tracker/github-followed-projects.ts';
import type { ProjectList } from '#src/services/github-task-tracker/github-project-list.ts';
import { PersonalGithubTicketFields } from '#src/services/github-task-tracker/personal-github-ticket-fields.ts';
import { GithubReadBudgets } from '#src/services/github-task-tracker/github-read-budgets.ts';
import {
  type FoundTicket,
  GithubTicketDetails,
} from '#src/services/github-task-tracker/github-ticket-details.ts';

const maxEpicPages = 2;

const githubTaskTrackerPropsSchema = githubAppConfigSchema
  .pick({ appId: true, privateKey: true })
  .extend({
    request: z.custom<GithubRequest>((value) => value instanceof Function),
  });

const githubTrackerQuerySchema = trackerQuerySchema.extend({
  projectIds: z
    .array(z.string().min(1))
    .max(maxFollowedProjects)
    .describe(
      'The node ids of the followed Projects to read, and no others. None reads nothing.',
    ),
  account: z.object({
    login: z
      .string()
      .regex(/^[A-Za-z\d](?:[A-Za-z\d-]{0,38})$/u, 'Expected a GitHub login'),
    kind: z.enum(['organization', 'user']),
  }),
});

/** Whether an epic's priority came from a Project's Priority field or its `P1`–`P3` label. */
type PrioritySource = 'field' | 'label';

interface ReadEpics {
  epics: Map<string, Epic>;
  prioritySources: Map<string, PrioritySource>;
  found: Map<string, FoundTicket>;
  truncated: boolean;
}

/**
 * Reads the Projects a query names by `projectIds`, however long ago they were updated, as
 * initiatives, the `epic`-labelled issues in each as epics and their sub-issues, in order, as
 * tickets, with an installation token. At most `maxFollowedProjects` Projects,
 * `epicPageSize × maxEpicPages` epics a Project and `maxTicketsPerEpic` tickets an epic, so a
 * read sends at most 101 epic queries and one details query for every hundred tickets found: the labels, assignees, latest
 * comment and closing pull requests of a sub-issue are asked for once per ticket found, not
 * under every possible sub-issue of every epic page, which GitHub would price per parent.
 * GitHub gives apps no access to Projects a personal account owns. With the owner's
 * `projectsToken` the Projects of a personal account are listed and their items found with
 * that token, and the issues and sub-issues are still read with the installation token, at
 * most 201 epic queries and the details queries.
 *
 * A query's `fieldMapping` names, per Project owner, the fields each ticket's priority value and
 * due date are read from, on the ticket's item in its epic's first Project.
 *
 * Every answer, the token's included, carries GitHub's `rateLimit`. A read stops with
 * `TrackerRateLimitedError` when GitHub refuses it or leaves too little of the hour of the
 * installation or of the token to send another query, and a finished read that left too
 * little says when to read again.
 */
export class GithubTaskTracker implements TaskTracker {
  private readonly graphql: GithubGraphql;
  private readonly tokenGraphql: ProjectsTokenGraphql;

  constructor(props: z.input<typeof githubTaskTrackerPropsSchema>) {
    const valid = githubTaskTrackerPropsSchema.parse(props);
    this.graphql = new AppGithubGraphql(valid);
    this.tokenGraphql = new PersonalProjectsTokenGraphql({
      request: valid.request,
    });
  }

  async read(query: TrackerQuery): Promise<TrackerSnapshot> {
    const { account, installationId, projectsToken, projectIds, fieldMapping } =
      githubTrackerQuerySchema.parse(query);
    const personalToken =
      account.kind === 'organization' ? undefined : projectsToken;
    if (account.kind !== 'organization' && personalToken === undefined) {
      throw new TrackerAccountUnsupportedError({
        provider: 'github',
        accountKind: account.kind,
      });
    }

    return GithubReadBudget.translated(() =>
      this.readProjects({
        installationId,
        personalToken,
        projectIds,
        fieldMapping: new GithubFieldMapping({ fieldMapping }),
      }),
    );
  }

  private async readProjects(props: {
    installationId: string;
    personalToken: string | undefined;
    projectIds: readonly string[];
    fieldMapping: GithubFieldMapping;
  }): Promise<TrackerSnapshot> {
    const { installationId, personalToken, projectIds, fieldMapping } = props;
    const budgets = new GithubReadBudgets();
    const installation = budgets.installation.meter(
      await this.graphql.forInstallation(installationId),
    );
    const token =
      personalToken === undefined
        ? undefined
        : budgets.token.meter(this.tokenGraphql.forToken(personalToken));
    const { projects, truncated, pages } =
      token === undefined
        ? await GithubTaskTracker.organisationProjects({
            installation,
            projectIds,
          })
        : await GithubTaskTracker.personalProjects({
            installation,
            token,
            projectIds,
          });
    const read: ReadEpics = {
      epics: new Map(),
      prioritySources: new Map(),
      found: new Map(),
      truncated,
    };
    const projectEpics = new Map<string, Epic[]>();
    for (const project of projects) {
      projectEpics.set(
        project.id,
        await GithubTaskTracker.readEpics({ pages, project, read }),
      );
    }

    const details = await GithubTaskTracker.ticketDetails({
      installation,
      token,
      fieldMapping,
    }).read(read.found);

    return {
      initiatives: projects.map((project) =>
        GithubTrackerRecords.initiative({
          project,
          epics: projectEpics.get(project.id) ?? [],
        }),
      ),
      epics: [...read.epics.values()],
      tickets: details.tickets,
      activity: details.activity,
      truncated: read.truncated || details.truncated,
      ...budgets.report(),
    };
  }

  /** A personal account, read with a token, takes its tickets' mapped values through it. */
  private static ticketDetails(props: {
    installation: GraphqlCall;
    token: GraphqlCall | undefined;
    fieldMapping: GithubFieldMapping;
  }): GithubTicketDetails {
    const { installation, token, fieldMapping } = props;
    return new GithubTicketDetails({
      graphql: installation,
      fieldMapping,
      personalFields:
        token === undefined
          ? undefined
          : new PersonalGithubTicketFields({ token, fieldMapping }),
    });
  }

  private static async personalProjects(props: {
    installation: GraphqlCall;
    token: GraphqlCall;
    projectIds: readonly string[];
  }): Promise<ProjectList> {
    const { token, projectIds } = props;
    const pages = new PersonalGithubEpicPages({
      token,
      installation: props.installation,
    });
    return new GithubFollowedProjects().list({
      call: token,
      ids: projectIds,
      pages,
    });
  }

  private static async organisationProjects(props: {
    installation: GraphqlCall;
    projectIds: readonly string[];
  }): Promise<ProjectList> {
    const pages = new InstallationGithubEpicPages({
      installation: props.installation,
    });
    return new GithubFollowedProjects().list({
      call: props.installation,
      ids: props.projectIds,
      pages,
    });
  }

  /** One Project's epics, merged into `read`: an epic already read in another Project gains this one as an initiative. */
  private static async readEpics(props: {
    pages: EpicPages;
    project: GithubProject;
    read: ReadEpics;
  }): Promise<Epic[]> {
    const { pages, project, read } = props;
    const found: Epic[] = [];
    let after: string | null = null;

    for (let page = 0; page < maxEpicPages; page += 1) {
      const items = await pages.page({ projectId: project.id, after });
      for (const item of items.items) {
        const issue = item.content;
        if (issue !== null && issue.labels.epic) {
          if (!read.epics.has(issue.id)) {
            GithubTaskTracker.collectTickets({ read, issue, project });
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

      after = items.endCursor;
      if (!items.hasNextPage || after === null) {
        return found;
      }
    }
    read.truncated = true;
    return found;
  }

  /** Keeps the earliest Target date and the first Priority field read, lets a Priority field replace a label fallback from an earlier Project, and keeps the first non-null description and engineer any Project's read supplied. */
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
            description: known.description ?? epic.description,
            engineer: known.engineer ?? epic.engineer,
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
    project: GithubProject;
  }): void {
    const { read, issue } = props;
    const { id: projectId, ownerLogin } = props.project;
    for (const [position, node] of issue.subIssues.nodes.entries()) {
      read.found.set(node.id, {
        node,
        epicId: issue.id,
        position,
        projectId,
        ownerLogin,
      });
    }
    if (issue.subIssues.totalCount > issue.subIssues.nodes.length) {
      read.truncated = true;
    }
  }
}

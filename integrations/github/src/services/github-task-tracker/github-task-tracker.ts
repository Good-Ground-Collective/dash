import {
  type Epic,
  type TaskTracker,
  type Ticket,
  type TicketActivity,
  TrackerAccountUnsupportedError,
  type TrackerQuery,
  trackerQuerySchema,
  type TrackerSnapshot,
} from '@dash/integrations-core';
import { z } from 'zod';

import { githubAppConfigSchema } from '#src/contracts/github-app-config.ts';
import type { GithubRequest } from '#src/contracts/github-request.ts';
import { githubTrackerQueries } from '#src/contracts/github-tracker-queries.ts';
import { GithubTrackerRecords } from '#src/contracts/github-tracker-records.ts';
import {
  type GithubEpicIssue,
  type GithubProject,
  githubProjectsDataSchema,
  githubUserProjectsDataSchema,
} from '#src/contracts/github-tracker-response.ts';
import {
  AppGithubGraphql,
  type GithubGraphql,
  type GraphqlCall,
} from '#src/services/github-graphql/github-graphql.ts';
import {
  PersonalProjectsTokenGraphql,
  type ProjectsTokenGraphql,
} from '#src/services/github-graphql/projects-token-graphql.ts';
import {
  type EpicPages,
  InstallationGithubEpicPages,
  PersonalGithubEpicPages,
} from '#src/services/github-task-tracker/github-epic-pages.ts';

const maxProjects = 10;
const maxEpicPages = 2;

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

interface ProjectList {
  projects: GithubProject[];
  truncated: boolean;
  pages: EpicPages;
}

interface ReadEpics {
  epics: Map<string, Epic>;
  prioritySources: Map<string, PrioritySource>;
  tickets: Map<string, Ticket>;
  activity: TicketActivity[];
  truncated: boolean;
}

/**
 * Reads an organisation's Projects as initiatives, the `epic`-labelled issues in each as
 * epics and their sub-issues, in order, as tickets, with an installation token. At most
 * 10 Projects (most recently updated first), 100 epics a Project and 50 tickets an epic,
 * so a read costs at most 21 requests.
 * GitHub gives apps no access to Projects a personal account owns. With the owner's
 * `projectsToken` the Projects of a personal account are listed and their items found with
 * that token, and the issues and sub-issues are still read with the installation token, at
 * most 41 requests.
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
    const { account, installationId, projectsToken } =
      githubTrackerQuerySchema.parse(query);
    const personalToken =
      account.kind === 'organization' ? undefined : projectsToken;
    if (account.kind !== 'organization' && personalToken === undefined) {
      throw new TrackerAccountUnsupportedError({
        provider: 'github',
        accountKind: account.kind,
      });
    }

    const installation = await this.graphql.forInstallation(installationId);
    const { projects, truncated, pages } =
      personalToken === undefined
        ? await GithubTaskTracker.organisationProjects({
            installation,
            login: account.login,
          })
        : await this.personalProjects({
            installation,
            login: account.login,
            token: personalToken,
          });
    const read: ReadEpics = {
      epics: new Map(),
      prioritySources: new Map(),
      tickets: new Map(),
      activity: [],
      truncated,
    };
    const projectEpics = new Map<string, Epic[]>();
    for (const project of projects) {
      projectEpics.set(
        project.id,
        await GithubTaskTracker.readEpics({ pages, project, read }),
      );
    }

    return {
      initiatives: projects.map((project) =>
        GithubTrackerRecords.initiative({
          project,
          epics: projectEpics.get(project.id) ?? [],
        }),
      ),
      epics: [...read.epics.values()],
      tickets: [...read.tickets.values()],
      activity: read.activity,
      truncated: read.truncated,
    };
  }

  private async personalProjects(props: {
    installation: GraphqlCall;
    login: string;
    token: string;
  }): Promise<ProjectList> {
    const token = this.tokenGraphql.forToken(props.token);
    const data = githubUserProjectsDataSchema.parse(
      await token({
        query: githubTrackerQueries.userProjects,
        variables: { login: props.login, first: maxProjects },
      }),
    );
    return {
      projects: data.user?.projectsV2.nodes ?? [],
      truncated: data.user?.projectsV2.pageInfo.hasNextPage ?? false,
      pages: new PersonalGithubEpicPages({
        token,
        installation: props.installation,
      }),
    };
  }

  private static async organisationProjects(props: {
    installation: GraphqlCall;
    login: string;
  }): Promise<ProjectList> {
    const data = githubProjectsDataSchema.parse(
      await props.installation({
        query: githubTrackerQueries.projects,
        variables: { login: props.login, first: maxProjects },
      }),
    );
    return {
      projects: data.organization?.projectsV2.nodes ?? [],
      truncated: data.organization?.projectsV2.pageInfo.hasNextPage ?? false,
      pages: new InstallationGithubEpicPages({
        installation: props.installation,
      }),
    };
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

      after = items.endCursor;
      if (!items.hasNextPage || after === null) {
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
      read.tickets.set(
        node.id,
        GithubTrackerRecords.ticket({ node, epicId: issue.id, position }),
      );
      read.activity.push(...GithubTrackerRecords.activity(node));
    }
    if (issue.subIssues.totalCount > issue.subIssues.nodes.length) {
      read.truncated = true;
    }
  }
}

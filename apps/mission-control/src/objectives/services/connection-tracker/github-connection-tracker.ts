import type {
  TaskTracker,
  TrackerQuery,
  TrackerSnapshot,
} from '@dash/integrations-core';
import { z } from 'zod';

import type { GithubProjectFollowReader } from '#src/connections/repositories/github-project-follows/github-project-follow-repository.ts';
import type { ProjectsTokenVault } from '#src/connections/services/projects-token-vault/projects-token-vault.ts';
import type { ObjectiveSyncTarget } from '#src/objectives/contracts/objective-records.ts';
import {
  ObjectiveConnectionUnreadableError,
  ObjectiveInstallationSuspendedError,
  ObjectiveProjectsTokenUnreadableError,
} from '#src/objectives/errors.ts';
import type { ConnectionTracker } from '#src/objectives/services/connection-tracker/connection-tracker.ts';
import type { FieldMappingResolver } from '#src/objectives/services/field-mapping-resolver/field-mapping-resolver.ts';

const githubConnectionTrackerPropsSchema = z.object({
  tracker: z.custom<TaskTracker>(),
  projectsTokens: z
    .custom<Pick<ProjectsTokenVault, 'open'>>()
    .nullable()
    .describe(
      'Opens a personal account’s Projects token. Null when tokens are off, so a personal account can’t be read.',
    ),
  projectFollows: z
    .custom<GithubProjectFollowReader>()
    .describe(
      'The Projects followed on each connection. A connection that follows none reads nothing.',
    ),
  fieldMappings: z.custom<Pick<FieldMappingResolver, 'githubFieldsOf'>>(),
});

/**
 * Reads a GitHub installation's Projects through the app, refusing a suspended or unreadable
 * connection. A personal account is read with the Projects token its owner added. A connection
 * that follows Projects reads exactly those, and one that follows none reads nothing, without
 * opening a Projects token or calling GitHub. The read asks for the priority and due date
 * fields mapped for each login.
 */
export class GithubConnectionTracker implements ConnectionTracker {
  private readonly tracker: TaskTracker;
  private readonly projectsTokens: Pick<ProjectsTokenVault, 'open'> | null;
  private readonly projectFollows: GithubProjectFollowReader;
  private readonly fieldMappings: Pick<FieldMappingResolver, 'githubFieldsOf'>;

  constructor(props: z.input<typeof githubConnectionTrackerPropsSchema>) {
    const parsed = githubConnectionTrackerPropsSchema.parse(props);
    this.tracker = parsed.tracker;
    this.projectsTokens = parsed.projectsTokens;
    this.projectFollows = parsed.projectFollows;
    this.fieldMappings = parsed.fieldMappings;
  }

  async read(target: ObjectiveSyncTarget): Promise<TrackerSnapshot> {
    if (target.suspended) {
      throw new ObjectiveInstallationSuspendedError();
    }
    if (target.installationId === null || target.connectedBy === null) {
      throw new ObjectiveConnectionUnreadableError({
        connectionId: target.connectionId,
      });
    }

    const projectIds = await this.projectFollows.idsOf(target);
    if (projectIds.length === 0) {
      return {
        initiatives: [],
        epics: [],
        tickets: [],
        activity: [],
        truncated: false,
      };
    }

    const query: TrackerQuery = {
      installationId: target.installationId,
      account: target.account,
      projectIds,
    };
    const projectsToken = await this.projectsTokenOf(target);
    if (projectsToken !== null) {
      query.projectsToken = projectsToken;
    }
    const fieldMapping = await this.fieldMappings.githubFieldsOf({
      workspaceId: target.workspaceId,
      connectionId: target.connectionId,
    });
    if (Object.keys(fieldMapping).length > 0) {
      query.fieldMapping = fieldMapping;
    }
    return this.tracker.read(query);
  }

  /** Null for an organisation, which the app reads alone, and for a personal account the tracker then refuses. Throws when a stored token no longer opens. */
  private async projectsTokenOf(target: {
    connectionId: string;
    account: { kind: string };
  }): Promise<string | null> {
    if (target.account.kind !== 'user' || this.projectsTokens === null) {
      return null;
    }
    const token = await this.projectsTokens.open({
      connectionId: target.connectionId,
    });
    if (token === null) {
      throw new ObjectiveProjectsTokenUnreadableError({
        connectionId: target.connectionId,
      });
    }
    return token;
  }
}

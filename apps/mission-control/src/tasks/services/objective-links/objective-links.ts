import { z } from 'zod';

import type { ObjectiveLinkReader } from '#src/objectives/repositories/objective-records/objective-link-reader.ts';
import { ObjectiveNotFoundError } from '#src/objectives/errors.ts';
import type { TaskLinks } from '#src/tasks/contracts/task.ts';
import type { ThreadScopeKind } from '#src/tasks/definitions/task-states/task-states.ts';

const storedObjectiveLinksPropsSchema = z.object({
  objectives: z.custom<ObjectiveLinkReader>(),
});

const githubIssueUrl =
  /^https:\/\/github\.com\/([^/\s]+)\/([^/\s]+)\/issues\/\d+(?:[/?#].*)?$/u;

/**
 * What a linked task takes from its objective: the thread's scope, the task's links, and the
 * repository its URL names, if any. `provider` is the tracker that holds the objective.
 */
export interface ObjectiveScope {
  scopeKind: ThreadScopeKind;
  scopeId: string;
  links: TaskLinks;
  repository: string | null;
  provider: string;
}

export interface ObjectiveLinks {
  /**
   * The scope, links, repository and provider for research about the workspace's initiative or epic
   * `objectiveId`. Rejects with `ObjectiveNotFoundError` when the workspace has no such objective.
   */
  resolve(props: {
    workspaceId: string;
    objectiveId: string;
  }): Promise<ObjectiveScope>;
}

/** Resolves an objective from what the workspace's connections stored. Only a GitHub epic, whose URL is an issue, gets a repository here, so research on an initiative or a Jira epic runs in a scratch folder. A mission chooses its repository in `MissionCheckouts`. */
export class StoredObjectiveLinks implements ObjectiveLinks {
  private readonly objectives: ObjectiveLinkReader;

  constructor(props: z.input<typeof storedObjectiveLinksPropsSchema>) {
    this.objectives = storedObjectiveLinksPropsSchema.parse(props).objectives;
  }

  async resolve(props: {
    workspaceId: string;
    objectiveId: string;
  }): Promise<ObjectiveScope> {
    const found = await this.objectives.linkFor({
      workspaceId: props.workspaceId,
      nodeId: props.objectiveId,
    });
    if (found === null) {
      throw new ObjectiveNotFoundError({ id: props.objectiveId });
    }

    const match =
      found.level === 'epic' ? githubIssueUrl.exec(found.url) : null;
    return {
      scopeKind: found.level,
      scopeId: props.objectiveId,
      links:
        found.level === 'epic'
          ? { epic: found.url }
          : { initiative: found.url },
      repository: match === null ? null : `${match[1]}/${match[2]}`,
      provider: found.provider,
    };
  }
}

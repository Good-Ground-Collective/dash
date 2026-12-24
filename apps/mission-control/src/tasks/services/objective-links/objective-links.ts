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
 * repository the task runs in, if any. `provider` is the tracker that holds the objective.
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
   * The scope, links, repository and provider for research about the person's initiative or epic
   * `objectiveId`. Rejects with `ObjectiveNotFoundError` when it is not one the person can see.
   */
  resolve(props: {
    ownerUserId: string;
    objectiveId: string;
  }): Promise<ObjectiveScope>;
}

/** Resolves an objective from what the person's connections stored. Only a GitHub epic, whose URL is an issue, names a repository; an initiative or a Jira epic runs in a scratch folder. */
export class StoredObjectiveLinks implements ObjectiveLinks {
  private readonly objectives: ObjectiveLinkReader;

  constructor(props: z.input<typeof storedObjectiveLinksPropsSchema>) {
    this.objectives = storedObjectiveLinksPropsSchema.parse(props).objectives;
  }

  async resolve(props: {
    ownerUserId: string;
    objectiveId: string;
  }): Promise<ObjectiveScope> {
    const found = await this.objectives.linkFor({
      connectedBy: props.ownerUserId,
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

import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { randomUUID } from 'node:crypto';

import type { ArtifactComments } from '#src/artifacts/repositories/artifact-comments/artifact-comments.ts';
import { questionIds } from '#src/questions/__tests__/support/agent-question-fixtures.ts';
import type { PendingArtifact } from '#src/questions/services/question-artifact-gate/__tests__/support/artifact-gate-world.ts';

/** Comments the owner of the question fixtures' account leaves on its artifacts. */
export class ArtifactGateComments {
  private readonly comments: ArtifactComments;

  constructor(comments: ArtifactComments) {
    this.comments = comments;
  }

  /** Posts a comment on version 1 of the artifact, resolving it when `resolved`. */
  async leave(
    pending: PendingArtifact,
    options: { resolved: boolean },
  ): Promise<void> {
    const target = {
      workspaceId: foundingWorkspaceId,
      artifactId: pending.artifactId,
    };
    const posted = await this.comments.post({
      id: randomUUID(),
      ...target,
      authorUserId: questionIds.ada,
      version: 1,
      variantKey: null,
      body: 'Tighten the spacing.',
      anchor: null,
      textAnchor: null,
    });
    if (posted.outcome !== 'posted') {
      throw new TypeError('The comment was not posted');
    }
    if (options.resolved) {
      await this.comments.resolve({ ...target, commentId: posted.comment.id });
    }
  }
}

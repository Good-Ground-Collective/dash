import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { randomUUID } from 'node:crypto';

import { z } from 'zod';

import type {
  ArtifactCommentAnchor,
  ArtifactCommentTextAnchor,
  ArtifactCommentRecord,
} from '#src/artifacts/contracts/artifact-comment-records.ts';
import type { ArtifactProblem } from '#src/artifacts/contracts/artifact-records.ts';
import { ArtifactStatusEnvelopes } from '#src/artifacts/services/artifact-status-envelopes/artifact-status-envelopes.ts';
import { AgentQuestionFixtures } from '#src/questions/__tests__/support/agent-question-fixtures.ts';
import type { QuestionsHarness } from '#src/questions/__tests__/support/questions-harness.ts';

const inboxArrangementsPropsSchema = z.object({
  served: z.custom<QuestionsHarness>(),
});

/** Comments and settled versions of a principal other than the bench key's, and comments on the bench's own artifacts, set up in the records a `QuestionsHarness` serves. */
export class InboxArrangements {
  private readonly served: QuestionsHarness;

  constructor(props: z.input<typeof inboxArrangementsPropsSchema>) {
    this.served = inboxArrangementsPropsSchema.parse(props).served;
    this.served.artifactWorld.comments.knowAuthor({
      userId: this.served.ownerId(),
      name: 'Ada',
    });
  }

  /** The owner, or `authorUserId`, comments on `artifactId` with `body`, and the stored comment answers. */
  async comment(props: {
    artifactId: string;
    body?: string;
    anchor?: ArtifactCommentAnchor;
    textAnchor?: ArtifactCommentTextAnchor;
    variantKey?: string;
    authorUserId?: string;
  }): Promise<ArtifactCommentRecord> {
    const result = await this.served.artifactWorld.comments.post({
      id: randomUUID(),
      workspaceId: foundingWorkspaceId,
      authorUserId: props.authorUserId ?? this.served.ownerId(),
      artifactId: props.artifactId,
      version: 1,
      variantKey: props.variantKey ?? null,
      body: props.body ?? 'The button looks off',
      anchor: props.anchor ?? null,
      textAnchor: props.textAnchor ?? null,
    });
    if (result.outcome !== 'posted') {
      throw new Error('The comment was not posted');
    }
    return result.comment;
  }

  /** Records version 1 of a new artifact for `principalId` and accepts it, with `userId` known as a person who may comment on it. Answers the artifact's id and its verdict's envelope id. */
  async acceptedFor(props: {
    principalId: string;
    userId: string;
  }): Promise<{ artifactId: string; statusId: string }> {
    this.served.artifactWorld.comments.knowAuthor({
      userId: props.userId,
      name: 'Grace',
    });
    return this.settled({ principalId: props.principalId, problems: null });
  }

  /** Records version 1 of a new artifact for `principalId` and settles it: rejected with `problems`, or accepted when they are null. Answers the artifact's id and its verdict's envelope id. */
  async settled(props: {
    principalId: string;
    problems: ArtifactProblem[] | null;
  }): Promise<{ artifactId: string; statusId: string }> {
    const artifactId = randomUUID();
    const versionId = randomUUID();
    await this.served.artifactWorld.artifacts.recordVersion({
      principalId: props.principalId,
      workspaceId: foundingWorkspaceId,
      versionId,
      artifactId,
      sessionId: AgentQuestionFixtures.SESSION,
      agentId: null,
      title: 'Login screen',
      kind: 'html',
      links: null,
      audience: 'record',
      version: 1,
      widths: ['compact'],
      variants: [
        {
          key: 'a',
          label: 'a',
          sha256: 'a'.repeat(64),
          bytes: 10,
          mediaType: 'text/html',
        },
      ],
      addresses: [],
    });
    const state = props.problems === null ? 'accepted' : 'rejected';
    if (props.problems === null) {
      await this.served.artifactWorld.artifacts.markAccepted({ versionId });
    } else {
      await this.served.artifactWorld.artifacts.markRejected({
        versionId,
        problems: props.problems,
      });
    }
    return {
      artifactId,
      statusId: ArtifactStatusEnvelopes.idOf({ versionId, state }),
    };
  }
}

import { expect, it } from 'vitest';

import {
  ArtifactFixtures,
  type ArtifactWorld,
  artifactPrincipals,
} from '#src/artifacts/__tests__/support/artifact-world.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const {
  ARTIFACT_ID: artifactId,
  OTHER_ARTIFACT_ID: otherArtifactId,
  comment: commentOn,
  envelope,
  version,
} = ArtifactFixtures;

const first = artifactPrincipals.first;
const second = artifactPrincipals.second;

/** Which comments wait for an agent's inbox, and marking them delivered. */
export class ArtifactCommentDeliveryCases {
  static define(world: () => ArtifactWorld): void {
    ArtifactCommentDeliveryCases.waiting(world);
    ArtifactCommentDeliveryCases.waitingOnSeveralQuestions(world);
    ArtifactCommentDeliveryCases.delivering(world);
  }

  private static waiting(world: () => ArtifactWorld): void {
    it('lists the principal’s undelivered comments with their artifact’s session and question', async () => {
      const { artifacts, comments } = world();
      const questionId = await world().question();
      await artifacts.recordVersion(
        version(envelope(1), { sessionId: 'session-9' }),
      );
      await artifacts.linkQuestion({
        workspaceId: foundingWorkspaceId,
        principalId: first,
        artifactIds: [artifactId],
        questionId,
      });
      const posted = await comments.post(commentOn(artifactId));
      const id = posted.outcome === 'posted' ? posted.comment.id : '';

      const waiting = await comments.undelivered({
        workspaceId: foundingWorkspaceId,
        principalId: first,
        limit: 10,
      });

      expect(
        waiting.map(({ comment, sessionId, questionId: asked }) => ({
          id: comment.id,
          sessionId,
          questionId: asked,
        })),
      ).toEqual([{ id, sessionId: 'session-9', questionId }]);
    });

    it('lists no more than the limit, and none of another principal’s', async () => {
      const { artifacts, comments } = world();
      await artifacts.recordVersion(version(envelope(1)));
      await artifacts.recordVersion(
        version(envelope(2), {
          principalId: second,
          artifactId: otherArtifactId,
        }),
      );
      await comments.post(commentOn(artifactId));
      await comments.post(commentOn(artifactId));
      await comments.post(commentOn(otherArtifactId));

      const firstsTwo = await comments.undelivered({
        workspaceId: foundingWorkspaceId,
        principalId: first,
        limit: 1,
      });
      const seconds = await comments.undelivered({
        workspaceId: foundingWorkspaceId,
        principalId: second,
        limit: 10,
      });

      expect(firstsTwo).toHaveLength(1);
      expect(seconds.map(({ comment }) => comment.artifactId)).toEqual([
        otherArtifactId,
      ]);
    });
  }

  private static waitingOnSeveralQuestions(world: () => ArtifactWorld): void {
    type Which = 'earlier' | 'later';
    const commentedQuestion = async (props: {
      link: Which[];
      close: Which[];
    }) => {
      const { artifacts, comments } = world();
      const questions = {
        earlier: await world().question(),
        later: await world().question(),
      };
      await artifacts.recordVersion(version(envelope(1)));
      for (const which of props.link) {
        await artifacts.linkQuestion({
          workspaceId: foundingWorkspaceId,
          principalId: first,
          artifactIds: [artifactId],
          questionId: questions[which],
        });
      }
      for (const which of props.close) {
        await world().closeQuestion(questions[which]);
      }
      await comments.post(commentOn(artifactId));

      const waiting = await comments.undelivered({
        workspaceId: foundingWorkspaceId,
        principalId: first,
        limit: 10,
      });
      return { questions, asked: waiting.map((entry) => entry.questionId) };
    };

    it('names the open question that was opened most recently', async () => {
      const { questions, asked } = await commentedQuestion({
        link: ['earlier', 'later'],
        close: [],
      });

      expect(asked).toEqual([questions.later]);
    });

    it('names the older open question when the newer one is closed', async () => {
      const { questions, asked } = await commentedQuestion({
        link: ['earlier', 'later'],
        close: ['later'],
      });

      expect(asked).toEqual([questions.earlier]);
    });

    it('names no question when every linked question is closed', async () => {
      const { asked } = await commentedQuestion({
        link: ['earlier', 'later'],
        close: ['earlier', 'later'],
      });

      expect(asked).toEqual([null]);
    });

    it('names the question opened last even when it was linked first', async () => {
      const { questions, asked } = await commentedQuestion({
        link: ['later', 'earlier'],
        close: [],
      });

      expect(asked).toEqual([questions.later]);
    });
  }

  private static delivering(world: () => ArtifactWorld): void {
    it('marks the principal’s comments delivered once, and stops listing them', async () => {
      const { artifacts, comments } = world();
      await artifacts.recordVersion(version(envelope(1)));
      const posted = await comments.post(commentOn(artifactId));
      const id = posted.outcome === 'posted' ? posted.comment.id : '';

      const marked = await comments.markDelivered({
        workspaceId: foundingWorkspaceId,
        principalId: first,
        commentIds: [id],
      });
      const again = await comments.markDelivered({
        workspaceId: foundingWorkspaceId,
        principalId: first,
        commentIds: [id],
      });

      expect(marked).toEqual([id]);
      expect(again).toEqual([]);
      expect(
        await comments.undelivered({
          workspaceId: foundingWorkspaceId,
          principalId: first,
          limit: 10,
        }),
      ).toEqual([]);
      expect(
        (
          await comments.listInWorkspace({
            workspaceId: foundingWorkspaceId,
            artifactId,
          })
        )?.[0]?.deliveredAt,
      ).toBeInstanceOf(Date);
    });

    it('leaves another principal’s comment and unknown ids undelivered', async () => {
      const { artifacts, comments } = world();
      await artifacts.recordVersion(
        version(envelope(2), {
          principalId: second,
          artifactId: otherArtifactId,
        }),
      );
      const posted = await comments.post(commentOn(otherArtifactId));
      const id = posted.outcome === 'posted' ? posted.comment.id : '';

      const marked = await comments.markDelivered({
        workspaceId: foundingWorkspaceId,
        principalId: first,
        commentIds: [id, envelope(9)],
      });

      expect(marked).toEqual([]);
      expect(
        await comments.undelivered({
          workspaceId: foundingWorkspaceId,
          principalId: second,
          limit: 10,
        }),
      ).toHaveLength(1);
    });
  }
}

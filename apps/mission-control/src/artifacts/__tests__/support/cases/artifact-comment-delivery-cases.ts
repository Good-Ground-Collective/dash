import { expect, it } from 'vitest';

import {
  ArtifactFixtures,
  type ArtifactWorld,
  artifactPrincipals,
} from '#src/artifacts/__tests__/support/artifact-world.ts';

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
        principalId: first,
        artifactIds: [artifactId],
        questionId,
      });
      const posted = await comments.post(commentOn(artifactId));
      const id = posted.outcome === 'posted' ? posted.comment.id : '';

      const waiting = await comments.undelivered({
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
        principalId: first,
        limit: 1,
      });
      const seconds = await comments.undelivered({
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
    it('names the newest question the artifact is attached to', async () => {
      const { artifacts, comments } = world();
      const earlier = await world().question();
      const later = await world().question();
      await artifacts.recordVersion(version(envelope(1)));
      for (const questionId of [earlier, later]) {
        await artifacts.linkQuestion({
          principalId: first,
          artifactIds: [artifactId],
          questionId,
        });
      }
      await comments.post(commentOn(artifactId));

      const waiting = await comments.undelivered({
        principalId: first,
        limit: 10,
      });

      expect(waiting.map(({ questionId }) => questionId)).toEqual([later]);
    });
  }

  private static delivering(world: () => ArtifactWorld): void {
    it('marks the principal’s comments delivered once, and stops listing them', async () => {
      const { artifacts, comments } = world();
      await artifacts.recordVersion(version(envelope(1)));
      const posted = await comments.post(commentOn(artifactId));
      const id = posted.outcome === 'posted' ? posted.comment.id : '';

      const marked = await comments.markDelivered({
        principalId: first,
        commentIds: [id],
      });
      const again = await comments.markDelivered({
        principalId: first,
        commentIds: [id],
      });

      expect(marked).toEqual([id]);
      expect(again).toEqual([]);
      expect(
        await comments.undelivered({ principalId: first, limit: 10 }),
      ).toEqual([]);
      expect(
        (
          await comments.listForOwner({
            ownerUserId: artifactPrincipals.owner,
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
        principalId: first,
        commentIds: [id, envelope(9)],
      });

      expect(marked).toEqual([]);
      expect(
        await comments.undelivered({ principalId: second, limit: 10 }),
      ).toHaveLength(1);
    });
  }
}

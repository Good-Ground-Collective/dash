import { expect, it } from 'vitest';

import {
  artifactColleagueName,
  ArtifactFixtures,
  artifactPrincipals,
  type ArtifactWorld,
  otherArtifactWorkspaceId,
} from '#src/artifacts/__tests__/support/artifact-world.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const {
  ARTIFACT_ID: artifactId,
  OTHER_ARTIFACT_ID: otherArtifactId,
  comment: commentOn,
  envelope,
  version,
} = ArtifactFixtures;

/** Who may post, list and resolve comments, and on which artifact. */
export class ArtifactCommentWorkspaceCases {
  static define(world: () => ArtifactWorld): void {
    ArtifactCommentWorkspaceCases.members(world);
    ArtifactCommentWorkspaceCases.targets(world);
  }

  private static members(world: () => ArtifactWorld): void {
    it('refuses to post, list or resolve from another workspace, changing nothing', async () => {
      const { artifacts, comments } = world();
      await artifacts.recordVersion(version(envelope(1)));
      const mine = await comments.post(commentOn(artifactId));
      if (mine.outcome !== 'posted') {
        throw new TypeError('A member can comment on the workspace’s artifact');
      }
      const elsewhere = { workspaceId: otherArtifactWorkspaceId, artifactId };

      const posted = await comments.post(
        commentOn(artifactId, { workspaceId: otherArtifactWorkspaceId }),
      );
      const listed = await comments.listInWorkspace(elsewhere);
      const resolved = await comments.resolve({
        ...elsewhere,
        commentId: mine.comment.id,
      });

      expect(posted).toEqual({ outcome: 'notFound' });
      expect(listed).toBeNull();
      expect(resolved).toEqual({ outcome: 'notFound' });
      await expect(
        comments.listInWorkspace({
          workspaceId: foundingWorkspaceId,
          artifactId,
        }),
      ).resolves.toMatchObject([{ id: mine.comment.id, status: 'open' }]);
    });

    it('takes a comment by a member who owns none of the agents, as theirs', async () => {
      const { artifacts, comments } = world();
      await artifacts.recordVersion(version(envelope(1)));

      const posted = await comments.post(
        commentOn(artifactId, {
          authorUserId: artifactPrincipals.colleague,
        }),
      );

      expect(posted).toMatchObject({
        outcome: 'posted',
        comment: {
          authorUserId: artifactPrincipals.colleague,
          authorName: artifactColleagueName,
        },
      });
    });
  }

  private static targets(world: () => ArtifactWorld): void {
    it('refuses an artifact that does not exist', async () => {
      const { comments } = world();

      const posted = await comments.post(commentOn(artifactId));
      const listed = await comments.listInWorkspace({
        workspaceId: foundingWorkspaceId,
        artifactId: artifactId,
      });

      expect(posted).toEqual({ outcome: 'notFound' });
      expect(listed).toBeNull();
    });

    it("does not resolve another artifact's comment through this one", async () => {
      const { artifacts, comments } = world();
      await artifacts.recordVersion(version(envelope(1)));
      await artifacts.recordVersion(
        version(envelope(2), { artifactId: otherArtifactId }),
      );
      const other = await comments.post(commentOn(otherArtifactId));
      if (other.outcome !== 'posted') {
        throw new TypeError('A member can comment on the workspace’s artifact');
      }

      const resolved = await comments.resolve({
        workspaceId: foundingWorkspaceId,
        artifactId: artifactId,
        commentId: other.comment.id,
      });

      expect(resolved).toEqual({ outcome: 'notFound' });
    });
  }
}

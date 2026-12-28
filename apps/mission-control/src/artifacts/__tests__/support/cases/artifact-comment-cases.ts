import { randomUUID } from 'node:crypto';

import { expect, it } from 'vitest';

import {
  ArtifactFixtures,
  type ArtifactWorld,
  artifactOwnerName,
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

const anchor = {
  selector: 'main > button.primary',
  textSnippet: 'Sign in',
  box: { x: 10, y: 20, width: 120, height: 40 },
  viewportWidth: 390,
};

/** Storing, numbering, listing and closing comments. */
export class ArtifactCommentCases {
  static define(world: () => ArtifactWorld): void {
    ArtifactCommentCases.storing(world);
    ArtifactCommentCases.numbering(world);
    ArtifactCommentCases.resolving(world);
    ArtifactCommentCases.addressing(world);
    ArtifactCommentCases.unaddressable(world);
    ArtifactCommentCases.counting(world);
  }

  private static storing(world: () => ArtifactWorld): void {
    it('stores a comment open and undelivered, with its anchor, version and author name', async () => {
      const { artifacts, comments } = world();
      await artifacts.recordVersion(version(envelope(1)));
      const input = commentOn(artifactId, {
        variantKey: 'a',
        anchor,
        body: 'Make this bigger',
      });

      const result = await comments.post(input);

      expect(result).toMatchObject({
        outcome: 'posted',
        comment: {
          id: input.id,
          artifactId: artifactId,
          version: 1,
          variantKey: 'a',
          authorUserId: artifactPrincipals.owner,
          authorName: artifactOwnerName,
          body: 'Make this bigger',
          anchor,
          number: 1,
          status: 'open',
          addressedInVersion: null,
          deliveredAt: null,
        },
      });
    });
  }

  private static numbering(world: () => ArtifactWorld): void {
    it('numbers comments from 1 per artifact and lists them oldest first', async () => {
      const { artifacts, comments } = world();
      await artifacts.recordVersion(version(envelope(1)));
      await artifacts.recordVersion(
        version(envelope(2), { artifactId: otherArtifactId }),
      );

      const posted = [
        await comments.post(commentOn(artifactId, { body: 'first' })),
        await comments.post(commentOn(otherArtifactId, { body: 'other' })),
        await comments.post(commentOn(artifactId, { body: 'second' })),
      ];

      expect(
        posted.map((result) =>
          result.outcome === 'posted' ? result.comment.number : null,
        ),
      ).toEqual([1, 1, 2]);
      const listed = await comments.listInWorkspace({
        workspaceId: foundingWorkspaceId,
        artifactId: artifactId,
      });
      expect(listed?.map((comment) => comment.body)).toEqual([
        'first',
        'second',
      ]);
    });

    it('answers an empty list for an artifact with no comments', async () => {
      const { artifacts, comments } = world();
      await artifacts.recordVersion(version(envelope(1)));

      const listed = await comments.listInWorkspace({
        workspaceId: foundingWorkspaceId,
        artifactId: artifactId,
      });

      expect(listed).toEqual([]);
    });
  }

  private static resolving(world: () => ArtifactWorld): void {
    it('resolves a comment once and reports a second resolve as already done', async () => {
      const { artifacts, comments } = world();
      await artifacts.recordVersion(version(envelope(1)));
      const posted = await comments.post(commentOn(artifactId));
      if (posted.outcome !== 'posted') {
        throw new TypeError('A member can comment on the workspace’s artifact');
      }
      const target = {
        workspaceId: foundingWorkspaceId,
        artifactId: artifactId,
        commentId: posted.comment.id,
      };

      const first = await comments.resolve(target);
      const second = await comments.resolve(target);

      expect(first).toMatchObject({
        outcome: 'resolved',
        comment: { status: 'resolved' },
      });
      expect(second).toMatchObject({
        outcome: 'alreadyResolved',
        comment: { status: 'resolved' },
      });
    });
  }

  private static addressing(world: () => ArtifactWorld): void {
    it('marks the open comments a new version lists as addressed by it', async () => {
      const { artifacts, comments } = world();
      await artifacts.recordVersion(version(envelope(1)));
      const answered = commentOn(artifactId);
      const ignored = commentOn(artifactId);
      await comments.post(answered);
      await comments.post(ignored);

      await artifacts.recordVersion(
        version(envelope(2), { version: 2, addresses: [answered.id] }),
      );

      const listed = await comments.listInWorkspace({
        workspaceId: foundingWorkspaceId,
        artifactId: artifactId,
      });
      expect(listed).toMatchObject([
        { id: answered.id, status: 'addressed', addressedInVersion: 2 },
        { id: ignored.id, status: 'open', addressedInVersion: null },
      ]);
    });
  }

  private static unaddressable(world: () => ArtifactWorld): void {
    it('leaves a resolved comment and another artifact’s comment alone when a version lists them', async () => {
      const { artifacts, comments } = world();
      await artifacts.recordVersion(version(envelope(1)));
      await artifacts.recordVersion(
        version(envelope(2), { artifactId: otherArtifactId }),
      );
      const resolved = commentOn(artifactId);
      const foreign = commentOn(otherArtifactId);
      await comments.post(resolved);
      await comments.post(foreign);
      await comments.resolve({
        workspaceId: foundingWorkspaceId,
        artifactId: artifactId,
        commentId: resolved.id,
      });

      await artifacts.recordVersion(
        version(envelope(3), {
          version: 2,
          addresses: [resolved.id, foreign.id],
        }),
      );

      const mine = await comments.listInWorkspace({
        workspaceId: foundingWorkspaceId,
        artifactId: artifactId,
      });
      const theirs = await comments.listInWorkspace({
        workspaceId: foundingWorkspaceId,
        artifactId: otherArtifactId,
      });
      expect(mine).toMatchObject([{ status: 'resolved' }]);
      expect(theirs).toMatchObject([{ status: 'open' }]);
    });

    it('keeps a comment open when the version that lists it is not recorded', async () => {
      const { artifacts, comments } = world();
      await artifacts.recordVersion(version(envelope(1)));
      const waiting = commentOn(artifactId);
      await comments.post(waiting);

      const rival = await artifacts.recordVersion(
        version(envelope(2), { addresses: [waiting.id] }),
      );

      expect(rival).toEqual({ outcome: 'conflict' });
      const listed = await comments.listInWorkspace({
        workspaceId: foundingWorkspaceId,
        artifactId: artifactId,
      });
      expect(listed).toMatchObject([{ status: 'open' }]);
    });
  }

  private static counting(world: () => ArtifactWorld): void {
    it('counts only open comments for each artifact asked about, 0 for one with none', async () => {
      const { artifacts, comments } = world();
      await artifacts.recordVersion(version(envelope(1)));
      await artifacts.recordVersion(
        version(envelope(2), { artifactId: otherArtifactId }),
      );
      const addressed = commentOn(artifactId);
      const resolved = commentOn(artifactId);
      await comments.post(addressed);
      await comments.post(resolved);
      await comments.post(commentOn(artifactId));
      await comments.post(commentOn(artifactId));
      await comments.resolve({
        workspaceId: foundingWorkspaceId,
        artifactId: artifactId,
        commentId: resolved.id,
      });
      await artifacts.recordVersion(
        version(envelope(3), { version: 2, addresses: [addressed.id] }),
      );
      const empty = randomUUID();

      const counts = await comments.openCounts({
        workspaceId: foundingWorkspaceId,
        artifactIds: [artifactId, otherArtifactId, empty],
      });

      expect(Object.fromEntries(counts)).toEqual({
        [artifactId]: 2,
        [otherArtifactId]: 0,
        [empty]: 0,
      });
    });

    it('counts nothing when asked about no artifacts', async () => {
      const counts = await world().comments.openCounts({
        workspaceId: foundingWorkspaceId,
        artifactIds: [],
      });

      expect(counts.size).toBe(0);
    });
  }
}

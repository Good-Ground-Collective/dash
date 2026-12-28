import { expect, it } from 'vitest';

import type { ArtifactsDatabase } from '#src/artifacts/__tests__/support/artifacts-database.ts';
import { ArtifactFixtures } from '#src/artifacts/__tests__/support/artifact-world.ts';
import { artifactCommentTable } from '#src/artifacts/repositories/artifact-comments/artifact-comments-table.ts';

const {
  ARTIFACT_ID: artifactId,
  comment: commentOn,
  envelope,
  version,
} = ArtifactFixtures;

/** What only a real database keeps: numbering under concurrency, the checks, and the cascades. */
export class ArtifactCommentDatabaseCases {
  static define(database: () => ArtifactsDatabase): void {
    it('gives comments posted at the same moment distinct numbers', async () => {
      const { artifacts, comments } = database();
      await artifacts.recordVersion(version(envelope(1)));

      const results = await Promise.all(
        Array.from({ length: 6 }, () => comments.post(commentOn(artifactId))),
      );

      expect(
        results
          .map((result) =>
            result.outcome === 'posted' ? result.comment.number : 0,
          )
          .sort((left, right) => left - right),
      ).toEqual([1, 2, 3, 4, 5, 6]);
    });

    it('refuses an empty or oversized body', async () => {
      const { artifacts, comments } = database();
      await artifacts.recordVersion(version(envelope(1)));

      await expect(
        comments.post(commentOn(artifactId, { body: '' })),
      ).rejects.toThrow();
      await expect(
        comments.post(commentOn(artifactId, { body: 'x'.repeat(4001) })),
      ).rejects.toThrow();
    });

    it('refuses a comment with both an element anchor and a text anchor', async () => {
      const { artifacts, comments } = database();
      await artifacts.recordVersion(version(envelope(1), { kind: 'document' }));

      await expect(
        comments.post(
          commentOn(artifactId, {
            anchor: {
              selector: 'main',
              textSnippet: 'Sign in',
              box: { x: 0, y: 0, width: 10, height: 10 },
              viewportWidth: 390,
            },
            textAnchor: {
              quote: 'Sign in',
              prefix: '',
              suffix: '',
              sourceLines: { start: 1, end: 1 },
            },
          }),
        ),
      ).rejects.toThrow();
    });

    it('deletes comments with their artifact', async () => {
      const store = database();
      await store.artifacts.recordVersion(version(envelope(1)));
      await store.comments.post(commentOn(artifactId));

      await store.deletePrincipal(
        (await store.artifacts.find({ artifactId }))?.principalId ?? '',
      );

      expect(
        await store.database.system.select().from(artifactCommentTable),
      ).toEqual([]);
    });
  }
}

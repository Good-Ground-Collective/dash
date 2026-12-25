import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { expect, it } from 'vitest';

import {
  ArtifactFixtures,
  type ArtifactWorld,
} from '#src/artifacts/__tests__/support/artifact-world.ts';

const {
  ARTIFACT_ID: artifactId,
  comment: commentOn,
  envelope,
  version,
} = ArtifactFixtures;

const textAnchor = {
  quote: 'Entries are evicted when the cache is full.',
  prefix: 'Eviction ',
  suffix: ' The cache holds',
  sourceLines: { start: 42, end: 43 },
};

/** Comments pinned to a passage of a document are stored and listed with the passage they name. */
export class ArtifactTextAnchorCases {
  static define(world: () => ArtifactWorld): void {
    it('stores a text anchor and lists it back with no element anchor', async () => {
      const { artifacts, comments } = world();
      await artifacts.recordVersion(version(envelope(1), { kind: 'document' }));
      const input = commentOn(artifactId, { textAnchor });

      await comments.post(input);

      const listed = await comments.listInWorkspace({
        workspaceId: foundingWorkspaceId,
        artifactId,
      });
      expect(listed).toMatchObject([
        { id: input.id, anchor: null, textAnchor },
      ]);
    });

    it('refuses a text anchor on an artifact that is not a document and stores nothing', async () => {
      const { artifacts, comments } = world();
      await artifacts.recordVersion(version(envelope(1)));

      const result = await comments.post(commentOn(artifactId, { textAnchor }));

      expect(result).toEqual({ outcome: 'textAnchorNotAllowed' });
      expect(
        await comments.listInWorkspace({
          workspaceId: foundingWorkspaceId,
          artifactId,
        }),
      ).toEqual([]);
    });

    it('judges a text anchor by the kind of the version commented on, not the newest', async () => {
      const { artifacts, comments } = world();
      await artifacts.recordVersion(version(envelope(1), { kind: 'document' }));
      await artifacts.recordVersion(version(envelope(2), { version: 2 }));

      const onDocument = await comments.post(
        commentOn(artifactId, { version: 1, textAnchor }),
      );
      const onHtml = await comments.post(
        commentOn(artifactId, { version: 2, textAnchor }),
      );

      expect(onDocument.outcome).toBe('posted');
      expect(onHtml).toEqual({ outcome: 'textAnchorNotAllowed' });
    });
  }
}

import { expect, it } from 'vitest';

import {
  ArtifactFixtures,
  type ArtifactWorld,
} from '#src/artifacts/__tests__/support/artifact-world.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const { envelope, version } = ArtifactFixtures;

/** Accepting and rejecting pending versions. */
export class ArtifactSettlingCases {
  static define(world: () => ArtifactWorld): void {
    ArtifactSettlingCases.group1(world);
    ArtifactSettlingCases.group2(world);
  }

  private static group1(world: () => ArtifactWorld): void {
    it('accepts a pending version once', async () => {
      const { artifacts } = world();
      await artifacts.recordVersion(version(envelope(1)));

      const accepted = await artifacts.markAccepted({
        versionId: envelope(1),
      });
      const again = await artifacts.markAccepted({ versionId: envelope(1) });

      expect(accepted).toMatchObject({
        outcome: 'settled',
        workspaceId: foundingWorkspaceId,
        version: { status: 'accepted', problems: null },
      });
      expect(again).toMatchObject({
        outcome: 'alreadySettled',
        version: { status: 'accepted' },
      });
    });
    it('rejects a pending version with its problems', async () => {
      const { artifacts } = world();
      await artifacts.recordVersion(version(envelope(1)));
      const problems = [{ code: 'hash-mismatch', message: 'Bytes differ' }];

      const rejected = await artifacts.markRejected({
        versionId: envelope(1),
        problems,
      });

      expect(rejected).toMatchObject({
        outcome: 'settled',
        version: { status: 'rejected', problems },
      });
    });
    it('leaves a settled version as it is', async () => {
      const { artifacts } = world();
      await artifacts.recordVersion(version(envelope(1)));
      await artifacts.markAccepted({ versionId: envelope(1) });

      const rejected = await artifacts.markRejected({
        versionId: envelope(1),
        problems: [{ code: 'late', message: 'Too late' }],
      });

      expect(rejected).toMatchObject({
        outcome: 'alreadySettled',
        version: { status: 'accepted', problems: null },
      });
    });
  }

  private static group2(world: () => ArtifactWorld): void {
    it('reports a version it does not hold', async () => {
      const { artifacts } = world();

      expect(await artifacts.markAccepted({ versionId: envelope(9) })).toEqual({
        outcome: 'notFound',
      });
      expect(
        await artifacts.markRejected({ versionId: envelope(9), problems: [] }),
      ).toEqual({ outcome: 'notFound' });
    });
  }
}

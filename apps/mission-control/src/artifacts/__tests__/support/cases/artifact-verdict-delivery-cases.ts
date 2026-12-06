import { expect, it } from 'vitest';

import {
  ArtifactFixtures,
  type ArtifactWorld,
} from '#src/artifacts/__tests__/support/artifact-world.ts';

const { envelope, version } = ArtifactFixtures;

/** Which verdicts have not reached whatever waits on the artifact, and recording that one has. */
export class ArtifactVerdictDeliveryCases {
  static define(world: () => ArtifactWorld): void {
    it('lists a settled version whose verdict was not told, with its artifact, and not a pending one', async () => {
      const { artifacts } = world();
      await artifacts.recordVersion(version(envelope(1)));
      await artifacts.recordVersion(version(envelope(2), { version: 2 }));
      await artifacts.markAccepted({ versionId: envelope(1) });

      const waiting = await artifacts.undeliveredVerdicts({ limit: 10 });

      expect(waiting).toMatchObject([
        {
          artifact: { id: ArtifactFixtures.ARTIFACT_ID },
          version: {
            id: envelope(1),
            status: 'accepted',
            verdictDeliveredAt: null,
          },
        },
      ]);
    });
    it('stops listing a version once its verdict is recorded as told, and records it once', async () => {
      const { artifacts } = world();
      await artifacts.recordVersion(version(envelope(1)));
      await artifacts.markRejected({
        versionId: envelope(1),
        problems: [{ code: 'x', message: 'y' }],
      });

      const first = await artifacts.markVerdictDelivered({
        versionId: envelope(1),
      });
      const second = await artifacts.markVerdictDelivered({
        versionId: envelope(1),
      });

      expect([first, second]).toEqual([true, false]);
      expect(await artifacts.undeliveredVerdicts({ limit: 10 })).toEqual([]);
      expect(
        (await artifacts.findVersion({ versionId: envelope(1) }))?.version
          .verdictDeliveredAt,
      ).toBeInstanceOf(Date);
    });
    it('records nothing for a pending version or one that does not exist', async () => {
      const { artifacts } = world();
      await artifacts.recordVersion(version(envelope(1)));

      expect([
        await artifacts.markVerdictDelivered({ versionId: envelope(1) }),
        await artifacts.markVerdictDelivered({ versionId: envelope(99) }),
      ]).toEqual([false, false]);
    });
    it('lists at most the limit, oldest first', async () => {
      const { artifacts } = world();
      await artifacts.recordVersion(version(envelope(1)));
      await artifacts.recordVersion(version(envelope(2), { version: 2 }));
      await artifacts.markAccepted({ versionId: envelope(1) });
      await artifacts.markAccepted({ versionId: envelope(2) });

      const waiting = await artifacts.undeliveredVerdicts({ limit: 1 });

      expect(waiting.map(({ version: listed }) => listed.id)).toEqual([
        envelope(1),
      ]);
    });
  }
}

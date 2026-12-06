import { expect, it } from 'vitest';

import {
  ArtifactFixtures,
  type ArtifactWorld,
  artifactPrincipals,
} from '#src/artifacts/__tests__/support/artifact-world.ts';

const {
  ARTIFACT_ID: artifactId,
  OTHER_ARTIFACT_ID: otherArtifactId,
  envelope,
  version,
} = ArtifactFixtures;

const first = artifactPrincipals.first;
const second = artifactPrincipals.second;

/** Which verdicts wait for an agent's inbox, and marking them delivered. */
export class ArtifactStatusDeliveryCases {
  static define(world: () => ArtifactWorld): void {
    ArtifactStatusDeliveryCases.waiting(world);
    ArtifactStatusDeliveryCases.delivering(world);
  }

  private static waiting(world: () => ArtifactWorld): void {
    it('lists settled versions with their verdict and problems, and not pending ones', async () => {
      const { artifacts } = world();
      await artifacts.recordVersion(
        version(envelope(1), { sessionId: 'session-9' }),
      );
      await artifacts.recordVersion(version(envelope(2), { version: 2 }));
      await artifacts.recordVersion(version(envelope(3), { version: 3 }));
      const problems = [{ code: 'hash-mismatch', message: 'Bytes differ' }];
      await artifacts.markAccepted({ versionId: envelope(1) });
      await artifacts.markRejected({ versionId: envelope(2), problems });

      const waiting = await artifacts.undeliveredStatuses({
        principalId: first,
        limit: 10,
      });

      expect(waiting).toMatchObject([
        {
          versionId: envelope(1),
          artifactId,
          sessionId: 'session-9',
          version: 1,
          state: 'accepted',
          problems: [],
        },
        {
          versionId: envelope(2),
          artifactId,
          version: 2,
          state: 'rejected',
          problems,
        },
      ]);
    });

    it('lists no more than the limit, and none of another principal’s', async () => {
      const { artifacts } = world();
      await artifacts.recordVersion(version(envelope(1)));
      await artifacts.recordVersion(version(envelope(2), { version: 2 }));
      await artifacts.recordVersion(
        version(envelope(3), {
          principalId: second,
          artifactId: otherArtifactId,
        }),
      );
      for (const versionId of [envelope(1), envelope(2), envelope(3)]) {
        await artifacts.markAccepted({ versionId });
      }

      const limited = await artifacts.undeliveredStatuses({
        principalId: first,
        limit: 1,
      });
      const seconds = await artifacts.undeliveredStatuses({
        principalId: second,
        limit: 10,
      });

      expect(limited).toHaveLength(1);
      expect(seconds.map(({ versionId }) => versionId)).toEqual([envelope(3)]);
    });
  }

  private static delivering(world: () => ArtifactWorld): void {
    it('marks the principal’s settled versions delivered once, and stops listing them', async () => {
      const { artifacts } = world();
      await artifacts.recordVersion(version(envelope(1)));
      await artifacts.markAccepted({ versionId: envelope(1) });

      const marked = await artifacts.markStatusesDelivered({
        principalId: first,
        versionIds: [envelope(1)],
      });
      const again = await artifacts.markStatusesDelivered({
        principalId: first,
        versionIds: [envelope(1)],
      });

      expect(marked).toEqual([envelope(1)]);
      expect(again).toEqual([]);
      expect(
        await artifacts.undeliveredStatuses({ principalId: first, limit: 10 }),
      ).toEqual([]);
    });

    it('leaves a pending version, another principal’s version and unknown ids alone', async () => {
      const { artifacts } = world();
      await artifacts.recordVersion(version(envelope(1)));
      await artifacts.recordVersion(
        version(envelope(2), {
          principalId: second,
          artifactId: otherArtifactId,
        }),
      );
      await artifacts.markAccepted({ versionId: envelope(2) });

      const marked = await artifacts.markStatusesDelivered({
        principalId: first,
        versionIds: [envelope(1), envelope(2), envelope(9)],
      });

      expect(marked).toEqual([]);
      expect(
        await artifacts.undeliveredStatuses({ principalId: second, limit: 10 }),
      ).toHaveLength(1);
    });
  }
}

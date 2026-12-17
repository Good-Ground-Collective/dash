import { expect, it } from 'vitest';

import {
  ArtifactFixtures,
  type ArtifactWorld,
  artifactPrincipals,
} from '#src/artifacts/__tests__/support/artifact-world.ts';

const { envelope, version } = ArtifactFixtures;

/** Recording versions and moving the artifact with them. */
export class ArtifactRecordingCases {
  static define(world: () => ArtifactWorld): void {
    ArtifactRecordingCases.group1(world);
    ArtifactRecordingCases.group2(world);
    ArtifactRecordingCases.group3(world);
    ArtifactRecordingCases.audience(world);
  }

  private static audience(world: () => ArtifactWorld): void {
    it('records a version without an audience as for the record', async () => {
      const result = await world().artifacts.recordVersion(
        version(envelope(1)),
      );

      expect(result).toMatchObject({
        outcome: 'recorded',
        version: { audience: 'record' },
      });
    });

    it('keeps an audience of owner, and reads it back', async () => {
      const { artifacts } = world();
      await artifacts.recordVersion(
        version(envelope(1), { audience: 'owner' }),
      );

      expect(
        await artifacts.latest({ artifactId: ArtifactFixtures.ARTIFACT_ID }),
      ).toMatchObject({ audience: 'owner' });
    });
  }

  private static group1(world: () => ArtifactWorld): void {
    it('records the first version as a pending version of a new artifact', async () => {
      const result = await world().artifacts.recordVersion(
        version(envelope(1), {
          agentId: 'agent-7',
          links: { ticket: '#12' },
        }),
      );

      expect(result).toMatchObject({
        outcome: 'recorded',
        artifact: {
          id: ArtifactFixtures.ARTIFACT_ID,
          principalId: artifactPrincipals.first,
          sessionId: 'session-1',
          agentId: 'agent-7',
          title: 'Login screen',
          kind: 'html',
          links: { ticket: '#12' },
          latestVersion: 1,
        },
        version: {
          id: envelope(1),
          version: 1,
          widths: ['compact'],
          addresses: [],
          status: 'pending',
          problems: null,
        },
      });
    });
    it('answers a duplicate when the same envelope is recorded again', async () => {
      const { artifacts } = world();
      await artifacts.recordVersion(version(envelope(1)));

      const again = await artifacts.recordVersion(version(envelope(1)));

      expect(again.outcome).toBe('duplicate');
      expect(
        await artifacts.versions({ artifactId: ArtifactFixtures.ARTIFACT_ID }),
      ).toHaveLength(1);
    });
  }

  private static group2(world: () => ArtifactWorld): void {
    it('keeps the version a duplicate settled', async () => {
      const { artifacts } = world();
      await artifacts.recordVersion(version(envelope(1)));
      await artifacts.markAccepted({ versionId: envelope(1) });

      const again = await artifacts.recordVersion(version(envelope(1)));

      expect(again).toMatchObject({
        outcome: 'duplicate',
        version: { status: 'accepted' },
      });
    });
    it('moves the artifact to a revision', async () => {
      const { artifacts } = world();
      await artifacts.recordVersion(version(envelope(1)));

      const revised = await artifacts.recordVersion(
        version(envelope(2), {
          version: 2,
          title: 'Login screen, revised',
          kind: 'markdown',
          links: { pullRequest: '#34' },
        }),
      );

      expect(revised).toMatchObject({
        outcome: 'recorded',
        artifact: {
          latestVersion: 2,
          title: 'Login screen, revised',
          kind: 'markdown',
          links: { pullRequest: '#34' },
        },
      });
      expect(
        (await artifacts.latest({ artifactId: ArtifactFixtures.ARTIFACT_ID }))
          ?.id,
      ).toBe(envelope(2));
    });
  }

  private static group3(world: () => ArtifactWorld): void {
    it('never lowers the artifact when an older version arrives late', async () => {
      const { artifacts } = world();
      await artifacts.recordVersion(
        version(envelope(2), { version: 2, title: 'Second' }),
      );

      const late = await artifacts.recordVersion(
        version(envelope(1), { version: 1, title: 'First' }),
      );

      expect(late).toMatchObject({
        outcome: 'recorded',
        artifact: { latestVersion: 2, title: 'Second' },
      });
      expect(
        (
          await artifacts.versions({
            artifactId: ArtifactFixtures.ARTIFACT_ID,
          })
        ).map((recorded) => recorded.version),
      ).toEqual([1, 2]);
    });
  }
}

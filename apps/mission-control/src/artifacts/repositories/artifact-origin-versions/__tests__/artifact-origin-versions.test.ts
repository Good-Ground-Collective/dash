import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
} from 'vitest';

import {
  ArtifactFixtures,
  artifactPrincipals,
} from '#src/artifacts/__tests__/support/artifact-world.ts';
import { ArtifactsDatabase } from '#src/artifacts/__tests__/support/artifacts-database.ts';
import { DrizzleArtifactOriginVersions } from '#src/artifacts/repositories/artifact-origin-versions/artifact-origin-versions.ts';

const databaseUrl = inject('databaseUrl');
const { envelope, version } = ArtifactFixtures;

describe.skipIf(databaseUrl === null)(
  'DrizzleArtifactOriginVersions in Postgres',
  () => {
    let store: ArtifactsDatabase;
    let origin: DrizzleArtifactOriginVersions;

    beforeAll(async () => {
      store = await ArtifactsDatabase.open({
        serverUrl: databaseUrl ?? '',
        name: 'dash_test_artifact_origin_versions',
      });
      origin = new DrizzleArtifactOriginVersions({ database: store.database });
    });
    beforeEach(async () => {
      await store.reset();
    });
    afterAll(async () => {
      await store.close();
    });

    it('finds an accepted version with its variants and the principal that owns it', async () => {
      await store.artifacts.recordVersion(version(envelope(1)));
      await store.artifacts.markAccepted({ versionId: envelope(1) });

      const found = await origin.findAccepted({ versionId: envelope(1) });

      expect(found).toEqual({
        versionId: envelope(1),
        principalId: artifactPrincipals.first,
        kind: 'html',
        variants: version(envelope(1)).variants,
      });
    });

    it('gives an older version the kind it was reported with, not the kind of the newest', async () => {
      await store.artifacts.recordVersion(version(envelope(1)));
      await store.artifacts.markAccepted({ versionId: envelope(1) });
      await store.artifacts.recordVersion(
        version(envelope(2), { version: 2, kind: 'markdown' }),
      );
      await store.artifacts.markAccepted({ versionId: envelope(2) });

      const older = await origin.findAccepted({ versionId: envelope(1) });
      const newer = await origin.findAccepted({ versionId: envelope(2) });

      expect([older?.kind, newer?.kind]).toEqual(['html', 'markdown']);
    });

    it('does not find a pending or rejected version', async () => {
      await store.artifacts.recordVersion(version(envelope(1)));
      await store.artifacts.recordVersion(version(envelope(2), { version: 2 }));
      await store.artifacts.markRejected({
        versionId: envelope(2),
        problems: [{ code: 'external-resource', message: 'Loads a font' }],
      });

      const pending = await origin.findAccepted({ versionId: envelope(1) });
      const rejected = await origin.findAccepted({ versionId: envelope(2) });

      expect([pending, rejected]).toEqual([null, null]);
    });

    it('finds nothing for an id no version has', async () => {
      const found = await origin.findAccepted({ versionId: envelope(7) });

      expect(found).toBeNull();
    });
  },
);

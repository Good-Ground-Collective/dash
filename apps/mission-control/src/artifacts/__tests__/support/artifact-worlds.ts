import { afterAll, beforeAll, beforeEach, describe, inject } from 'vitest';

import { ArtifactsDatabase } from '#src/artifacts/__tests__/support/artifacts-database.ts';
import type { ArtifactWorld } from '#src/artifacts/__tests__/support/artifact-world.ts';
import { InMemoryArtifactWorld } from '#src/artifacts/__tests__/support/in-memory-artifact-world.ts';

/** Runs the same behavioural cases against the in-memory repositories and, when `DASH_TEST_DATABASE_URL` is set, the Postgres ones. */
export class ArtifactWorlds {
  static behaves(
    title: string,
    props: {
      databaseName: string;
      cases: (world: () => ArtifactWorld) => void;
      databaseCases?: (database: () => ArtifactsDatabase) => void;
    },
  ): void {
    describe(`${title} in memory`, () => {
      let world = new InMemoryArtifactWorld();
      beforeEach(() => {
        world = new InMemoryArtifactWorld();
      });
      props.cases(() => world);
    });

    const databaseUrl = inject('databaseUrl');
    describe.skipIf(databaseUrl === null)(`${title} in Postgres`, () => {
      let store: ArtifactsDatabase | undefined;
      beforeAll(async () => {
        if (databaseUrl !== null) {
          store = await ArtifactsDatabase.open({
            serverUrl: databaseUrl,
            name: props.databaseName,
          });
        }
      });
      beforeEach(async () => {
        await store?.reset();
      });
      afterAll(async () => {
        await store?.close();
      });
      const required = (): ArtifactsDatabase => {
        if (store === undefined) {
          throw new TypeError('Set DASH_TEST_DATABASE_URL to run these tests');
        }
        return store;
      };
      props.cases(required);
      props.databaseCases?.(required);
    });
  }
}

import { afterAll, beforeAll, beforeEach, inject } from 'vitest';

import { AgentProfilesDatabase } from '#src/agent-profiles/__tests__/support/agent-profiles-database.ts';

export class PerTestAgentProfilesDatabase {
  /** Registers hooks that open the database `name` for the block and empty it before each of its tests, and answers how to reach it. */
  static named(name: string): () => AgentProfilesDatabase {
    const databaseUrl = inject('databaseUrl');
    let store: AgentProfilesDatabase | undefined;

    beforeAll(async () => {
      if (databaseUrl !== null) {
        store = await AgentProfilesDatabase.open({
          serverUrl: databaseUrl,
          name,
        });
      }
    });
    beforeEach(async () => {
      await store?.reset();
    });
    afterAll(async () => {
      await store?.close();
    });

    return () => {
      if (store === undefined) {
        throw new TypeError('Set DASH_TEST_DATABASE_URL to run these tests');
      }
      return store;
    };
  }
}

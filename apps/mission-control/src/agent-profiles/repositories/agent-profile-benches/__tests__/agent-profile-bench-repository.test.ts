import { afterAll, beforeAll, beforeEach, describe, inject } from 'vitest';

import {
  AgentProfileBenchCases,
  type AgentProfileBenchStores,
} from '#src/agent-profiles/__tests__/support/agent-profile-bench-cases.ts';
import { AgentProfilesDatabase } from '#src/agent-profiles/__tests__/support/agent-profiles-database.ts';
import { InMemoryAgentProfileBenches } from '#src/agent-profiles/__tests__/support/in-memory-agent-profile-benches.ts';
import { InMemoryAgentProfiles } from '#src/agent-profiles/__tests__/support/in-memory-agent-profiles.ts';
import { InMemoryServicePrincipalRepository } from '#src/auth/__tests__/support/in-memory-service-principals.ts';

describe('assigned benches in memory', () => {
  let stores: AgentProfileBenchStores;
  beforeEach(() => {
    const profiles = new InMemoryAgentProfiles();
    const principals = new InMemoryServicePrincipalRepository();
    stores = {
      profiles,
      principals,
      assignments: new InMemoryAgentProfileBenches({ profiles, principals }),
    };
  });
  AgentProfileBenchCases.define(() => stores);
});

const databaseUrl = inject('databaseUrl');
describe.skipIf(databaseUrl === null)('assigned benches in Postgres', () => {
  let store: AgentProfilesDatabase | undefined;
  beforeAll(async () => {
    if (databaseUrl !== null) {
      store = await AgentProfilesDatabase.open({
        serverUrl: databaseUrl,
        name: 'dash_test_agent_profile_benches',
      });
    }
  });
  beforeEach(async () => {
    await store?.reset();
  });
  afterAll(async () => {
    await store?.close();
  });
  AgentProfileBenchCases.define(() => {
    if (store === undefined) {
      throw new TypeError('Set DASH_TEST_DATABASE_URL to run these tests');
    }
    return store;
  });
});

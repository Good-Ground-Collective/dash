import { afterAll, beforeAll, beforeEach, describe, inject } from 'vitest';

import { AgentProfileCases } from '#src/agent-profiles/__tests__/support/agent-profile-cases.ts';
import { AgentProfilesDatabase } from '#src/agent-profiles/__tests__/support/agent-profiles-database.ts';
import { InMemoryAgentProfiles } from '#src/agent-profiles/__tests__/support/in-memory-agent-profiles.ts';

describe('agent profiles in memory', () => {
  let profiles = new InMemoryAgentProfiles();
  beforeEach(() => {
    profiles = new InMemoryAgentProfiles();
  });
  AgentProfileCases.define(() => profiles);
});

const databaseUrl = inject('databaseUrl');
describe.skipIf(databaseUrl === null)('agent profiles in Postgres', () => {
  let store: AgentProfilesDatabase | undefined;
  beforeAll(async () => {
    if (databaseUrl !== null) {
      store = await AgentProfilesDatabase.open({
        serverUrl: databaseUrl,
        name: 'dash_test_agent_profiles',
      });
    }
  });
  beforeEach(async () => {
    await store?.reset();
  });
  afterAll(async () => {
    await store?.close();
  });
  AgentProfileCases.define(() => {
    if (store === undefined) {
      throw new TypeError('Set DASH_TEST_DATABASE_URL to run these tests');
    }
    return store.profiles;
  });
});

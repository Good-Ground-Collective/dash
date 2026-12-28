import { eq } from 'drizzle-orm';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
} from 'vitest';

import { agentProfilePeople } from '#src/agent-profiles/__tests__/support/agent-profile-fixtures.ts';
import { AgentProfilesDatabase } from '#src/agent-profiles/__tests__/support/agent-profiles-database.ts';
import {
  ClaudeTokenCases,
  type ClaudeTokenStore,
} from '#src/agent-profiles/__tests__/support/claude-tokens/claude-token-cases.ts';
import { InMemoryClaudeTokens } from '#src/agent-profiles/__tests__/support/claude-tokens/in-memory-claude-tokens.ts';
import { claudeTokenTable } from '#src/agent-profiles/repositories/claude-tokens/claude-tokens-table.ts';

const broken = { brokenAt: new Date(), brokenReason: 'refused' };

describe('Claude tokens in memory', () => {
  let store: ClaudeTokenStore;
  beforeEach(() => {
    const tokens = new InMemoryClaudeTokens();
    store = {
      tokens,
      breakToken: async (id) => tokens.record({ id, changes: broken }),
    };
  });
  ClaudeTokenCases.define(() => store);
});

const databaseUrl = inject('databaseUrl');
describe.skipIf(databaseUrl === null)('Claude tokens in Postgres', () => {
  let store: AgentProfilesDatabase | undefined;
  beforeAll(async () => {
    if (databaseUrl !== null) {
      store = await AgentProfilesDatabase.open({
        serverUrl: databaseUrl,
        name: 'dash_test_claude_tokens',
      });
    }
  });
  beforeEach(async () => {
    await store?.reset();
  });
  afterAll(async () => {
    await store?.close();
  });
  const opened = () => {
    if (store === undefined) {
      throw new TypeError('Set DASH_TEST_DATABASE_URL to run these tests');
    }
    return store;
  };
  ClaudeTokenCases.define(() => ({
    tokens: opened().tokens,
    breakToken: async (id) => {
      await opened()
        .database.system.update(claudeTokenTable)
        .set(broken)
        .where(eq(claudeTokenTable.id, id));
    },
  }));

  it('refuses a five-hour utilization above 1', async () => {
    await expect(
      opened().database.system.insert(claudeTokenTable).values({
        id: crypto.randomUUID(),
        ownerUserId: agentProfilePeople.ada,
        label: 'Laptop',
        sealedToken: 'sealed',
        lastFour: 'AAAA',
        fiveHourUtilization: 1.5,
      }),
    ).rejects.toMatchObject({
      cause: {
        code: '23514',
        constraint: 'claude_token_five_hour_utilization_check',
      },
    });
  });
});

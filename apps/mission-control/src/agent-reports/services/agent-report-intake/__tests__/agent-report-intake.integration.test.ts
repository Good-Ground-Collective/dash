import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

import {
  AgentReportFixtures,
  keptFromNuls,
  reportIds,
} from '#src/agent-reports/__tests__/support/agent-report-fixtures.ts';
import { AgentReportsDatabase } from '#src/agent-reports/__tests__/support/agent-reports-database.ts';
import { StoredAgentReportIntake } from '#src/agent-reports/services/agent-report-intake/agent-report-intake.ts';
import type { AgentCaller } from '#src/auth/contracts/service-account.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');
let store: AgentReportsDatabase | undefined;

const caller: AgentCaller = {
  principalId: reportIds.deskBench,
  workspaceId: foundingWorkspaceId,
  keyId: 'desk-key',
  scopes: [],
  hue: 'blue',
  account: { kind: 'bench', benchId: 'desk-bench' },
};

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await AgentReportsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_agent_report_intake',
    });
    await store.reset();
  }
});

afterAll(async () => {
  await store?.close();
});

describe.skipIf(databaseUrl === null)('agent report intake on Postgres', () => {
  it('stores a report that holds U+0000 with U+FFFD in their place and knows it when it is sent again', async () => {
    const database = AgentReportsDatabase.required(store);
    const intake = new StoredAgentReportIntake({
      reports: database.reports,
      benchStates: { find: async () => null },
    });
    const message = AgentReportFixtures.messageWithNuls();
    const report = { caller, reporterName: 'desk-bench', message };

    expect(await intake.take(report)).toEqual({
      outcome: 'created',
      reportId: message.id,
    });
    expect(await intake.take(report)).toEqual({
      outcome: 'duplicate',
      reportId: message.id,
    });

    expect(await database.stored()).toEqual([
      expect.objectContaining({
        ...keptFromNuls,
        taskId: null,
        receivedAt: expect.any(Date),
      }),
    ]);
  });
});

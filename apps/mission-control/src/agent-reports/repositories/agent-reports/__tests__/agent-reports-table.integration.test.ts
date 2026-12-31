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

import {
  AgentReportFixtures,
  reportIds,
} from '#src/agent-reports/__tests__/support/agent-report-fixtures.ts';
import { AgentReportsDatabase } from '#src/agent-reports/__tests__/support/agent-reports-database.ts';
import { agentReportTable } from '#src/agent-reports/repositories/agent-reports/agent-reports-table.ts';
import { serviceProfileTable } from '#src/auth/repositories/service-principals/service-principals-table.ts';
import { taskTable } from '#src/tasks/repositories/tasks/tasks-table.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { workspaceTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

const databaseUrl = inject('databaseUrl');
let store: AgentReportsDatabase | undefined;

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await AgentReportsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_agent_reports_table',
    });
  }
});

afterAll(async () => {
  await store?.close();
});

describe.skipIf(databaseUrl === null)('the agent_report table', () => {
  const desk = AgentReportFixtures.draft({
    claimedTaskId: reportIds.deskTask,
  });
  const elsewhere = AgentReportFixtures.elsewhereDraft();

  beforeEach(async () => {
    const opened = AgentReportsDatabase.required(store);
    await opened.reset();
    await opened.reports.store(desk);
    await opened.reports.store(elsewhere);
  });

  async function reportOfDesk() {
    const rows = await AgentReportsDatabase.required(store).stored();
    return rows.find(({ id }) => id === desk.id);
  }

  it('clears only the task link when the task is deleted', async () => {
    await AgentReportsDatabase.required(store)
      .database.system.delete(taskTable)
      .where(eq(taskTable.id, reportIds.deskTask));

    expect(await reportOfDesk()).toMatchObject({
      workspaceId: foundingWorkspaceId,
      reportedBy: reportIds.deskBench,
      taskId: null,
    });
  });

  it('clears only the key link when the sender’s key is deleted', async () => {
    await AgentReportsDatabase.required(store)
      .database.system.delete(serviceProfileTable)
      .where(eq(serviceProfileTable.principalId, reportIds.deskBench));

    expect(await reportOfDesk()).toMatchObject({
      workspaceId: foundingWorkspaceId,
      reportedBy: null,
      taskId: reportIds.deskTask,
    });
  });

  it('deletes a workspace’s reports with it, and no others', async () => {
    const opened = AgentReportsDatabase.required(store);
    await opened.database.system
      .delete(taskTable)
      .where(eq(taskTable.workspaceId, reportIds.otherWorkspace));
    await opened.database.system
      .delete(serviceProfileTable)
      .where(eq(serviceProfileTable.workspaceId, reportIds.otherWorkspace));

    await opened.database.system
      .delete(workspaceTable)
      .where(eq(workspaceTable.id, reportIds.otherWorkspace));

    expect((await opened.stored()).map(({ id }) => id)).toEqual([desk.id]);
  });

  it('shows a workspace only its own reports', async () => {
    const rows = await AgentReportsDatabase.required(
      store,
    ).database.inWorkspace(foundingWorkspaceId, (tx) =>
      tx.select({ id: agentReportTable.id }).from(agentReportTable),
    );

    expect(rows).toEqual([{ id: desk.id }]);
  });
});

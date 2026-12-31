import {
  afterAll,
  afterEach,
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
import { AgentReportsModule } from '#src/agent-reports/module.ts';
import { bench } from '#src/agents/__tests__/support/agent-heartbeat-fixtures.ts';
import { DrizzleBenchStateRepository } from '#src/benches/repositories/bench-states/bench-state-repository.ts';
import { QuestionsHarness } from '#src/questions/__tests__/support/questions-harness.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

let served: QuestionsHarness;

beforeEach(async () => {
  served = await QuestionsHarness.start();
  await served.useBenchKey(bench);
});

afterEach(async () => {
  await served.stop();
});

describe('POST /api/agents/:reporterName/mailbox storing agent reports', () => {
  it('stores a report and answers created with its reportId', async () => {
    const report = AgentReportFixtures.message();

    const response = await served.deliverAsBench([report]);

    expect(response.body).toEqual({
      results: [{ outcome: 'created', reportId: report.id }],
    });
    expect(served.agentReports.all()).toEqual([
      expect.objectContaining({
        id: report.id,
        workspaceId: foundingWorkspaceId,
        reportedBy: served.benchPrincipal(),
        reporterName: 'seth-laptop',
      }),
    ]);
  });

  it('answers the same envelope sent again as a duplicate', async () => {
    const report = AgentReportFixtures.message();
    await served.deliverAsBench([report]);

    const response = await served.deliverAsBench([report]);

    expect(response.body).toEqual({
      results: [{ outcome: 'duplicate', reportId: report.id }],
    });
    expect(served.agentReports.all()).toHaveLength(1);
  });

  it('announces nothing, asks nothing of anyone and keeps no mission note', async () => {
    await served.deliverAsBench([AgentReportFixtures.message()]);

    expect(served.published).toEqual([]);
    expect(await served.openNeedsYou()).toEqual([]);
    expect(served.missionNotes.size()).toBe(0);
  });

  it('answers a report that fails its schema as malformed', async () => {
    const response = await served.deliverAsBench([
      AgentReportFixtures.message({ summary: '' }),
    ]);

    expect(response.body).toMatchObject({
      results: [{ outcome: 'invalid', reason: 'malformed' }],
    });
    expect(served.agentReports.all()).toEqual([]);
  });
});

const databaseUrl = inject('databaseUrl');

describe.skipIf(databaseUrl === null)(
  'AgentReportsModule over the database',
  () => {
    let store: AgentReportsDatabase | undefined;

    beforeAll(async () => {
      if (databaseUrl !== null) {
        store = await AgentReportsDatabase.open({
          serverUrl: databaseUrl,
          name: 'dash_test_agent_reports_module',
        });
        await store.reset();
      }
    });

    afterAll(async () => {
      await store?.close();
    });

    it('stores what the bench last reported of itself with the report', async () => {
      const { database } = AgentReportsDatabase.required(store);
      await new DrizzleBenchStateRepository({ database }).update({
        workspaceId: foundingWorkspaceId,
        principalId: reportIds.deskBench,
        reportedAt: new Date('2026-12-05T09:00:00Z'),
        change: {
          info: {
            hostname: 'desk',
            os: { name: 'macOS', version: '26.0' },
            architecture: 'arm64',
            cpu: { model: 'M4', cores: 10 },
            memoryTotalBytes: 17_179_869_184,
            daemonVersion: '0.42.0',
          },
        },
      });
      const message = AgentReportFixtures.message({
        taskId: reportIds.deskTask,
      });

      const result = await AgentReportsModule.on({ database }).intake.take({
        caller: {
          principalId: reportIds.deskBench,
          workspaceId: foundingWorkspaceId,
          keyId: 'desk-key',
          scopes: [],
          hue: 'blue',
          account: { kind: 'bench', benchId: 'desk-bench' },
        },
        reporterName: 'desk-bench',
        message,
      });

      expect(result).toEqual({ outcome: 'created', reportId: message.id });
      expect(await AgentReportsDatabase.required(store).stored()).toEqual([
        expect.objectContaining({
          id: message.id,
          taskId: reportIds.deskTask,
          benchName: 'Desk bench',
          daemonVersion: '0.42.0',
          sandbox: null,
          writtenAt: new Date(message.emittedAt),
          receivedAt: expect.any(Date),
        }),
      ]);
    });
  },
);

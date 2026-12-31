import { agentReportsPerSessionMax } from '@good-ground-collective/agentic-communication-standards';
import { beforeEach, describe, expect, it } from 'vitest';

import {
  AgentReportFixtures,
  keptFromNuls,
  reportIds,
} from '#src/agent-reports/__tests__/support/agent-report-fixtures.ts';
import { InMemoryAgentReports } from '#src/agent-reports/__tests__/support/in-memory-agent-reports.ts';
import { StoredAgentReportIntake } from '#src/agent-reports/services/agent-report-intake/agent-report-intake.ts';
import type { AgentCaller } from '#src/auth/contracts/service-account.ts';
import type { BenchState } from '#src/benches/contracts/bench-state.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const caller: AgentCaller = {
  principalId: reportIds.deskBench,
  workspaceId: foundingWorkspaceId,
  keyId: 'desk-key',
  scopes: [],
  hue: 'blue',
  account: { kind: 'bench', benchId: 'desk-bench' },
};

const deskState: BenchState = {
  benchId: 'desk-bench',
  name: 'Desk bench',
  hue: 'blue',
  info: null,
  processes: null,
  harnesses: null,
  lastReportedAt: null,
};

let reports: InMemoryAgentReports;
let state: BenchState | null;
let intake: StoredAgentReportIntake;

beforeEach(() => {
  reports = new InMemoryAgentReports();
  state = deskState;
  intake = new StoredAgentReportIntake({
    reports,
    benchStates: {
      find: async ({ benchId }) => (benchId === 'desk-bench' ? state : null),
    },
  });
});

describe('StoredAgentReportIntake', () => {
  it('keeps the bench name and the daemon version the bench last reported', async () => {
    state = {
      ...deskState,
      info: {
        hostname: 'desk',
        os: { name: 'macOS', version: '26.0' },
        architecture: 'arm64',
        cpu: { model: 'M4', cores: 10 },
        memoryTotalBytes: 17_179_869_184,
        daemonVersion: '0.42.0',
      },
    };
    const message = AgentReportFixtures.message({ sandbox: 'container' });

    expect(
      await intake.take({ caller, reporterName: 'desk-bench', message }),
    ).toEqual({ outcome: 'created', reportId: message.id });
    expect(reports.all()).toEqual([
      expect.objectContaining({
        benchName: 'Desk bench',
        daemonVersion: '0.42.0',
        sandbox: 'container',
      }),
    ]);
  });

  it('leaves what nobody knows empty', async () => {
    await intake.take({
      caller,
      reporterName: 'desk-bench',
      message: AgentReportFixtures.message(),
    });

    expect(reports.all()).toEqual([
      expect.objectContaining({
        daemonVersion: null,
        sandbox: null,
        dashHooksVersion: null,
        repository: null,
        taskId: null,
      }),
    ]);
  });

  it('keeps no bench name or daemon version for a key with no bench', async () => {
    await intake.take({
      caller: { ...caller, account: { kind: 'agent', agentName: 'ci' } },
      reporterName: 'ci',
      message: AgentReportFixtures.message(),
    });

    expect(reports.all()).toEqual([
      expect.objectContaining({ benchName: null, daemonVersion: null }),
    ]);
  });
});

describe('StoredAgentReportIntake taking a report that holds U+0000', () => {
  it('keeps its text with U+FFFD in their place and knows it when it is sent again', async () => {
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

    expect(reports.all()).toEqual([expect.objectContaining(keptFromNuls)]);
  });

  it('keeps text made only of U+0000 as long as it was sent', async () => {
    const message = AgentReportFixtures.message({
      sessionId: '\0'.repeat(2),
      area: '\0'.repeat(3),
      summary: '\0'.repeat(4),
      details: '\0'.repeat(5),
    });

    expect(
      await intake.take({ caller, reporterName: 'desk-bench', message }),
    ).toEqual({ outcome: 'created', reportId: message.id });
    expect(reports.all()).toEqual([
      expect.objectContaining({
        sessionId: '\uFFFD'.repeat(2),
        area: '\uFFFD'.repeat(3),
        summary: '\uFFFD'.repeat(4),
        details: '\uFFFD'.repeat(5),
      }),
    ]);
  });
});

describe('StoredAgentReportIntake refusing a report', () => {
  it('answers a session past its limit as report-limit', async () => {
    for (let filed = 0; filed < agentReportsPerSessionMax; filed += 1) {
      await intake.take({
        caller,
        reporterName: 'desk-bench',
        message: AgentReportFixtures.message(),
      });
    }

    expect(
      await intake.take({
        caller,
        reporterName: 'desk-bench',
        message: AgentReportFixtures.message(),
      }),
    ).toMatchObject({ outcome: 'invalid', reason: 'report-limit' });
  });

  it('answers an id another workspace stored as id-in-use', async () => {
    const message = AgentReportFixtures.message();
    await reports.store(AgentReportFixtures.elsewhereDraft({ id: message.id }));

    expect(
      await intake.take({ caller, reporterName: 'desk-bench', message }),
    ).toMatchObject({ outcome: 'invalid', reason: 'id-in-use' });
  });
});

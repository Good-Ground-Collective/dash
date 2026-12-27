import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { beforeEach, describe, expect, it } from 'vitest';

import { AgentHeartbeatFixtures } from '#src/agents/__tests__/support/agent-heartbeat-fixtures.ts';
import { otherWorkspaceId } from '#src/agents/__tests__/support/agent-records-database.ts';
import { InMemoryAgentRecords } from '#src/agents/__tests__/support/in-memory-agent-records.ts';
import type { ServicePrincipal } from '#src/auth/contracts/principal.ts';
import { BenchFixtures } from '#src/benches/__tests__/support/bench-fixtures.ts';
import { benchIds } from '#src/benches/__tests__/support/bench-records-database.ts';
import { InMemoryBenchRecords } from '#src/benches/__tests__/support/in-memory-bench-records.ts';
import { BenchNotFoundError } from '#src/benches/errors.ts';
import { OwnedBenchToolingViews } from '#src/benches/services/bench-tooling/bench-tooling-views.ts';

const ownerUserId = '00000000-0000-4000-8000-0000000000a1';
const studioMac: ServicePrincipal = {
  id: '00000000-0000-4000-8000-0000000000b1',
  email: 'svc-00000000-0000-4000-8000-0000000000b1@service.invalid',
  name: 'Studio Mac',
  ownerUserId,
  workspaceId: foundingWorkspaceId,
  benchId: 'studio-mac',
  agentName: null,
  description: '',
  hue: 'neutral',
  scopes: [],
  createdAt: '2026-11-01T00:00:00.000Z',
  personal: false,
};

let records: InMemoryBenchRecords;
let sessions: InMemoryAgentRecords;

class Reports {
  static async info(props: {
    daemonVersion: string;
    plugins?: { id: string; version: string }[];
    dashHooksVersion?: string;
  }): Promise<void> {
    await records.update({
      principalId: studioMac.id,
      reportedAt: new Date('2026-11-30T12:00:00.000Z'),
      change: { info: { ...BenchFixtures.info().payload, ...props } },
    });
  }

  static view(
    latest: Record<string, string> = {},
    workspaceId: string = foundingWorkspaceId,
  ) {
    return new OwnedBenchToolingViews({
      principals: { listInWorkspace: async () => [studioMac] },
      states: records,
      sessions,
      versions: { latest: async () => latest },
    }).view({ workspaceId, benchId: 'studio-mac' });
  }
}

beforeEach(() => {
  sessions = new InMemoryAgentRecords();
  records = new InMemoryBenchRecords();
  records.addBench({
    principalId: studioMac.id,
    workspaceId: studioMac.workspaceId,
    benchId: 'studio-mac',
    name: studioMac.name,
  });
});

describe('OwnedBenchToolingViews', () => {
  it('compares the daemon and each plugin with its latest version', async () => {
    const latest = {
      'bench-daemon': '0.4.0',
      'flight-rules@flight-rules': '3.40.0',
      'dash-heartbeats@dash': '1.21.0',
    };
    await Reports.info({
      daemonVersion: '0.3.0',
      plugins: [
        { id: 'flight-rules@flight-rules', version: '3.39.0' },
        { id: 'dash-heartbeats@dash', version: '1.21.0' },
      ],
      dashHooksVersion: '1.4.2',
    });

    const view = await Reports.view(latest);

    expect(view).toEqual({
      benchId: 'studio-mac',
      behind: true,
      daemon: {
        id: 'bench-daemon',
        installedVersion: '0.3.0',
        latestVersion: '0.4.0',
        behind: true,
      },
      plugins: [
        {
          id: 'flight-rules@flight-rules',
          installedVersion: '3.39.0',
          latestVersion: '3.40.0',
          behind: true,
        },
        {
          id: 'dash-heartbeats@dash',
          installedVersion: '1.21.0',
          latestVersion: '1.21.0',
          behind: false,
        },
      ],
      dashHooksVersion: '1.4.2',
      outdatedSessions: [],
    });
  });

  it('is not behind when everything is current', async () => {
    const latest = { 'bench-daemon': '0.3.0', 'dash-heartbeats@dash': '1.0.0' };
    await Reports.info({
      daemonVersion: '0.3.0',
      plugins: [{ id: 'dash-heartbeats@dash', version: '1.0.0' }],
    });

    expect(await Reports.view(latest)).toMatchObject({
      behind: false,
      dashHooksVersion: null,
    });
  });
});

describe('OwnedBenchToolingViews of what is unknown', () => {
  it('shows a plugin the bench did not report as unknown, never behind', async () => {
    const latest = {
      'bench-daemon': '0.3.0',
      'flight-rules@flight-rules': '3.40.0',
    };
    await Reports.info({ daemonVersion: '0.3.0' });

    const view = await Reports.view(latest);

    expect(view.behind).toBe(false);
    expect(view.plugins[0]).toEqual({
      id: 'flight-rules@flight-rules',
      installedVersion: null,
      latestVersion: '3.40.0',
      behind: null,
    });
  });

  it('shows a version that is not a number as unknown, never behind', async () => {
    const latest = {
      'bench-daemon': '0.4.0',
      'dash-heartbeats@dash': '1.21.0',
    };
    await Reports.info({
      daemonVersion: 'dev',
      plugins: [{ id: 'dash-heartbeats@dash', version: 'unknown' }],
    });

    const view = await Reports.view(latest);

    expect(view.daemon.behind).toBeNull();
    expect(view.plugins[1]?.behind).toBeNull();
    expect(view.behind).toBeNull();
  });

  it('shows no latest version as unknown, never behind', async () => {
    await Reports.info({ daemonVersion: '0.3.0' });

    const view = await Reports.view();

    expect(view.daemon).toMatchObject({ latestVersion: null, behind: null });
    expect(view.behind).toBeNull();
  });

  it('shows a bench that has not reported with everything unknown', async () => {
    const latest = { 'bench-daemon': '0.4.0' };

    expect(await Reports.view(latest)).toMatchObject({
      behind: null,
      daemon: { installedVersion: null, latestVersion: '0.4.0', behind: null },
      dashHooksVersion: null,
    });
  });

  it('refuses a bench the workspace does not have', async () => {
    await expect(
      new OwnedBenchToolingViews({
        principals: { listInWorkspace: async () => [studioMac] },
        states: records,
        sessions,
        versions: { latest: async () => ({}) },
      }).view({ workspaceId: foundingWorkspaceId, benchId: 'someone-elses' }),
    ).rejects.toBeInstanceOf(BenchNotFoundError);
  });
});

class Sessions {
  static async report(props: {
    sessionId: string;
    version?: string;
    benchId?: string;
    pluginId?: string;
    workspace?: { repository?: string; directory?: string };
    reporter?: { reportedBy: string; workspaceId: string };
  }): Promise<void> {
    await sessions.record({
      reporterName: 'studio-mac',
      benchId: props.benchId ?? 'studio-mac',
      reportedBy: studioMac.id,
      workspaceId: foundingWorkspaceId,
      hue: 'blue',
      ...props.reporter,
      message: AgentHeartbeatFixtures.message({
        sessionId: props.sessionId,
        workspace: props.workspace,
        plugin:
          props.version === undefined
            ? undefined
            : {
                id: props.pluginId ?? 'dash-heartbeats@dash',
                version: props.version,
              },
      }),
    });
  }
}

describe('OwnedBenchToolingViews of sessions on an older plugin', () => {
  const latest = { 'dash-heartbeats@dash': '1.21.0' };

  beforeEach(async () => {
    await Reports.info({
      daemonVersion: '0.3.0',
      plugins: [{ id: 'dash-heartbeats@dash', version: '1.21.0' }],
    });
  });

  it('lists the sessions whose version is older than the bench installed, and no others', async () => {
    await Sessions.report({
      sessionId: 'old',
      version: '1.20.0',
      workspace: { repository: 'acme/widgets', directory: '/work/widgets' },
    });
    await Sessions.report({ sessionId: 'current', version: '1.21.0' });
    await Sessions.report({ sessionId: 'newer', version: '1.22.0' });

    const { outdatedSessions } = await Reports.view(latest);

    expect(outdatedSessions).toMatchObject([
      {
        sessionId: 'old',
        reporterName: 'studio-mac',
        repository: 'acme/widgets',
        directory: '/work/widgets',
        runningVersion: '1.20.0',
        installedVersion: '1.21.0',
      },
    ]);
  });

  it('lists only the asked workspace sessions for a bench id two workspaces hold', async () => {
    await records.addReportingBench(BenchFixtures.neighbourStudioMac());
    await Sessions.report({ sessionId: 'in-a', version: '1.20.0' });
    await Sessions.report({
      sessionId: 'in-b',
      version: '1.20.0',
      reporter: {
        reportedBy: benchIds.neighbourStudioMac,
        workspaceId: otherWorkspaceId,
      },
    });
    const listedIn = async (workspaceId: string) =>
      (await Reports.view(latest, workspaceId)).outdatedSessions.map(
        ({ sessionId }) => sessionId,
      );

    expect(await listedIn(foundingWorkspaceId)).toEqual(['in-a']);
    expect(await listedIn(otherWorkspaceId)).toEqual(['in-b']);
  });
});

describe('OwnedBenchToolingViews of sessions that cannot be compared', () => {
  const latest = { 'dash-heartbeats@dash': '1.21.0' };

  beforeEach(async () => {
    await Reports.info({
      daemonVersion: '0.3.0',
      plugins: [{ id: 'dash-heartbeats@dash', version: '1.21.0' }],
    });
  });

  it('never lists a session that reports no version, a version that is not one, or another plugin', async () => {
    await Sessions.report({ sessionId: 'silent' });
    await Sessions.report({ sessionId: 'odd', version: 'unknown' });
    await Sessions.report({
      sessionId: 'other-plugin',
      version: '0.1.0',
      pluginId: 'flight-rules@flight-rules',
    });

    expect((await Reports.view(latest)).outdatedSessions).toEqual([]);
  });

  it('never lists a session of another bench', async () => {
    await Sessions.report({
      sessionId: 'elsewhere',
      version: '1.0.0',
      benchId: 'other-mac',
    });

    expect((await Reports.view(latest)).outdatedSessions).toEqual([]);
  });

  it('lists nothing when the bench has not reported what it installed', async () => {
    records = new InMemoryBenchRecords();
    records.addBench({
      principalId: studioMac.id,
      workspaceId: studioMac.workspaceId,
      benchId: 'studio-mac',
      name: studioMac.name,
    });
    await Reports.info({ daemonVersion: '0.3.0' });
    await Sessions.report({ sessionId: 'old', version: '1.0.0' });

    expect((await Reports.view(latest)).outdatedSessions).toEqual([]);
  });

  it('lists nothing when the bench installed a version that is not one', async () => {
    await Reports.info({
      daemonVersion: '0.3.0',
      plugins: [{ id: 'dash-heartbeats@dash', version: 'unknown' }],
    });
    await Sessions.report({ sessionId: 'old', version: '1.0.0' });

    expect((await Reports.view(latest)).outdatedSessions).toEqual([]);
  });
});

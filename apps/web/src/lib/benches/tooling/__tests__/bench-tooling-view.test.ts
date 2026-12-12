import { describe, expect, it } from 'vitest';
import type { BenchTooling } from '#lib/api/benches/bench-tooling-contracts.ts';
import { BenchToolingView } from '#lib/benches/tooling/bench-tooling-view.ts';

const tooling: BenchTooling = {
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
      installedVersion: '3.47.0',
      latestVersion: '3.47.0',
      behind: false,
    },
    {
      id: 'dash-heartbeats@dash',
      installedVersion: null,
      latestVersion: '1.0.0',
      behind: null,
    },
  ],
  dashHooksVersion: '1.2.0',
  outdatedSessions: [],
};

describe('BenchToolingView rows', () => {
  it('marks each tool that is behind, current or not compared, and shows dash-hooks for information', () => {
    const rows = new BenchToolingView({ tooling }).rows;

    expect(rows.map(({ name, mark }) => [name, mark])).toEqual([
      ['Bench daemon', 'behind'],
      ['flight-rules', 'current'],
      ['dash-heartbeats', 'unknown'],
      ['dash-hooks', 'information'],
    ]);
  });

  it('shows the installed and latest versions, and no latest for dash-hooks', () => {
    const rows = new BenchToolingView({ tooling }).rows;

    expect(rows[0]).toMatchObject({
      installedVersion: '0.3.0',
      latestVersion: '0.4.0',
    });
    expect(rows[3]).toMatchObject({
      installedVersion: '1.2.0',
      latestVersion: null,
    });
  });
});

describe('BenchToolingView installedVersions', () => {
  it('changes when a plugin’s installed version changes, and not when only the latest does', () => {
    const before = new BenchToolingView({ tooling }).installedVersions;
    const updated = {
      ...tooling,
      plugins: [
        { ...tooling.plugins[0]!, installedVersion: '3.48.0' },
        tooling.plugins[1]!,
      ],
    };
    const newer = {
      ...tooling,
      daemon: { ...tooling.daemon, latestVersion: '0.5.0' },
    };

    expect(
      new BenchToolingView({ tooling: updated }).installedVersions,
    ).not.toBe(before);
    expect(new BenchToolingView({ tooling: newer }).installedVersions).toBe(
      before,
    );
  });
});

describe('BenchToolingView outdatedSessions', () => {
  const session = {
    reportedBy: '00000000-0000-4000-8000-0000000000b1',
    sessionId: 'old',
    reporterName: 'seth-laptop',
    harness: 'claude-code',
    status: 'complete',
    repository: null,
    directory: '/work/widgets',
    runningVersion: '1.0.0',
    installedVersion: '1.2.0',
    updatedAt: '2026-12-12T10:00:00.000Z',
  };
  const installed = {
    ...tooling,
    plugins: [
      {
        id: 'dash-heartbeats@dash',
        installedVersion: '1.2.0',
        latestVersion: '1.2.0',
        behind: false,
      },
    ],
  };

  it('names where each session works, preferring its repository, with the version it runs against the one installed', () => {
    const view = new BenchToolingView({
      tooling: {
        ...installed,
        outdatedSessions: [
          session,
          { ...session, sessionId: 'git', repository: 'acme/widgets' },
        ],
      },
    });

    expect(
      view.outdatedSessions.map(
        ({ key, workingIn, runningVersion, installedVersion }) => [
          key,
          workingIn,
          runningVersion,
          installedVersion,
        ],
      ),
    ).toEqual([
      [`${session.reportedBy}/old`, '/work/widgets', '1.0.0', '1.2.0'],
      [`${session.reportedBy}/git`, 'acme/widgets', '1.0.0', '1.2.0'],
    ]);
  });

  it('has no sessions to list when Mission Control found none', () => {
    expect(new BenchToolingView({ tooling }).outdatedSessions).toEqual([]);
  });
});

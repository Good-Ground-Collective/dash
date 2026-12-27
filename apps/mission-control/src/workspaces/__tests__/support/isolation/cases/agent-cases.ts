import { AgentArrangements } from '#src/workspaces/__tests__/support/isolation/arrangements/agent-arrangements.ts';
import { generateKeyPairSync } from 'node:crypto';
import type { RouteCase } from '#src/workspaces/__tests__/support/isolation/cases/contracts/route-case.ts';

const { privateKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs1', format: 'pem' },
  publicKeyEncoding: { type: 'pkcs1', format: 'pem' },
});

/** Agent sessions, benches and agent profiles. */
export class AgentCases {
  static reads(): RouteCase[] {
    return [
      {
        route: 'GET /api/agents/sessions',
        list: true,
        call: () => ({ url: '/api/agents/sessions' }),
      },
      {
        route: 'GET /api/benches',
        list: true,
        call: () => ({ url: '/api/benches' }),
      },
      {
        route: 'GET /api/benches/settings',
        list: true,
        call: () => ({ url: '/api/benches/settings' }),
      },
      {
        route: 'GET /api/benches/:benchId/settings',
        call: (t) => ({ url: `${AgentCases.bench(t.marker)}/settings` }),
      },
      {
        route: 'GET /api/benches/:benchId/tooling',
        call: (t) => ({ url: `${AgentCases.bench(t.marker)}/tooling` }),
      },
      {
        route: 'GET /api/benches/:benchId/metrics',
        call: (t) => ({
          url: `${AgentCases.bench(t.marker)}/metrics?from=2026-01-01T00:00:00Z&to=2026-01-02T00:00:00Z`,
        }),
      },
      {
        route: 'GET /api/benches/:benchId/harness-updates',
        call: (t) => ({ url: `${AgentCases.bench(t.marker)}/harness-updates` }),
      },
      {
        route: 'GET /api/claude-tokens',
        list: true,
        ownEmpty: 'Cy holds no token',
        call: () => ({ url: '/api/claude-tokens' }),
      },
      {
        route: 'GET /api/agent-profiles',
        list: true,
        call: () => ({ url: '/api/agent-profiles' }),
      },
      {
        route: 'GET /api/agent-profiles/:id',
        call: (t) => ({ url: AgentCases.profile(t.id(30)) }),
      },
    ];
  }

  static writes(): RouteCase[] {
    return [...AgentCases.benches(), ...AgentCases.profiles()];
  }

  private static benches(): RouteCase[] {
    return [
      {
        route: 'PUT /api/benches/:benchId/settings',
        call: (t) => ({
          url: `${AgentCases.bench(t.marker)}/settings`,
          payload: {
            added: [],
            removed: [],
            samplingIntervalSeconds: null,
          },
        }),
      },
      {
        route: 'PUT /api/benches/:benchId/personal',
        call: (t) => ({
          url: `${AgentCases.bench(t.marker)}/personal`,
          payload: { personal: false },
        }),
      },
      {
        route: 'POST /api/benches/:benchId/harness-updates',
        arrange: (stage) => AgentArrangements.updatableHarness(stage),
        call: (t) => ({
          url: `${AgentCases.bench(t.marker)}/harness-updates`,
          payload: { harnessId: 'claude-code' },
        }),
      },
    ];
  }

  private static profiles(): RouteCase[] {
    return [...AgentCases.identities(), ...AgentCases.settings()];
  }

  private static identities(): RouteCase[] {
    return [
      {
        route: 'POST /api/agent-profiles',
        refusal: {
          status: [201, 409],
          because: 'the body names no id, so the agent is made in the caller’s',
        },
        call: (t) => ({
          url: '/api/agent-profiles',
          payload: { name: `made-${t.tag}` },
        }),
      },
      {
        route: 'PATCH /api/agent-profiles/:id',
        call: (t) => ({
          url: AgentCases.profile(t.id(30)),
          payload: { persona: 'changed' },
        }),
      },
      {
        route: 'POST /api/agent-profiles/:id/archive',
        call: (t) => ({ url: `${AgentCases.profile(t.id(30))}/archive` }),
      },
      {
        route: 'POST /api/agent-profiles/:id/unarchive',
        call: (t) => ({ url: `${AgentCases.profile(t.id(30))}/unarchive` }),
      },
    ];
  }

  private static settings(): RouteCase[] {
    return [
      {
        route: 'PUT /api/agent-profiles/:id/benches',
        call: (t) => ({
          url: `${AgentCases.profile(t.id(30))}/benches`,
          payload: {
            benches: [{ benchId: t.id(14) }],
            defaultBenchId: t.id(14),
          },
        }),
      },
      {
        route: 'PUT /api/agent-profiles/:id/claude-tokens',
        call: (t) => ({
          url: `${AgentCases.profile(t.id(30))}/claude-tokens`,
          payload: { tokens: [] },
        }),
      },
      {
        route: 'PUT /api/agent-profiles/:id/github-app',
        arrange: (stage) => AgentArrangements.githubApp(stage),
        call: (t) => ({
          url: `${AgentCases.profile(t.id(30))}/github-app`,
          payload: {
            appId: '1',
            installationId: '2',
            slug: 'app',
            privateKey,
          },
        }),
      },
      {
        route: 'DELETE /api/agent-profiles/:id/github-app',
        call: (t) => ({ url: `${AgentCases.profile(t.id(30))}/github-app` }),
      },
    ];
  }

  private static bench(marker: string): string {
    return `/api/benches/${marker}-mac`;
  }

  private static profile(id: string): string {
    return `/api/agent-profiles/${id}`;
  }
}

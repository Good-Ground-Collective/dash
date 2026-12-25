import type { StubProfile } from './stub-profile.ts';

/**
 * Goodie, with a GitHub App and a default bench; Triage, with neither; and an archived agent. Their
 * ids follow the created ones.
 */
export class MissionAgents {
  static on(benchId: string): StubProfile[] {
    const agent = (serial: number, name: string): StubProfile => ({
      id: `a0000000-0000-4000-8000-${String(serial).padStart(12, '0')}`,
      name,
      persona: '',
      personaEnabled: true,
      plugins: [],
      benches: [],
      githubApp: null,
      archivedAt: null,
    });
    return [
      {
        ...agent(1, 'Goodie'),
        benches: [{ benchId, isDefault: true }],
        githubApp: {
          appId: '1',
          slug: 'goodie-coding-agent',
          installationId: '1',
          botLogin: 'goodie-coding-agent[bot]',
          checkedAt: new Date().toISOString(),
          broken: null,
        },
      },
      agent(2, 'Triage'),
      { ...agent(3, 'Retired'), archivedAt: new Date().toISOString() },
    ];
  }
}

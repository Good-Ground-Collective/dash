import { AgentProfileSeed } from '#support/visual/agent-profile-seed.ts';

/** The signed-in screens every theme and mode captures. */
export const screens = [
  { name: 'home', path: '/' },
  { name: 'home-all-objectives', path: '/?show=parked,done' },
  { name: 'github', path: '/github' },
  { name: 'github-mine', path: '/github?tab=mine' },
  { name: 'github-assigned', path: '/github?tab=assigned' },
  { name: 'github-ci', path: '/github?tab=ci' },
  { name: 'artifacts', path: '/artifacts' },
  { name: 'settings-profile', path: '/settings/profile' },
  { name: 'settings-security', path: '/settings/security' },
  { name: 'settings-workspace', path: '/settings/workspace' },
  { name: 'settings-workspace-members', path: '/settings/workspace/members' },
  { name: 'settings-github', path: '/settings/github' },
  { name: 'settings-watched-checks', path: '/settings/watched-checks' },
  { name: 'settings-briefings', path: '/settings/briefings' },
  { name: 'settings-claude-tokens', path: '/settings/claude-tokens' },
  { name: 'settings-benches', path: '/settings/benches' },
  { name: 'service-accounts', path: '/settings/service-accounts' },
  { name: 'settings-agents', path: '/settings/agents' },
  { name: 'settings-agent', path: AgentProfileSeed.PATH },
] as const;

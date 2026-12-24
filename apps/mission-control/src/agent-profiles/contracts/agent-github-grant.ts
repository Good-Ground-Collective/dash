import type { GithubAppInstallationGrant } from '#src/agent-profiles/contracts/github-app-minting.ts';

/**
 * What an agent's GitHub identity can do now. A broken one can do nothing until it is connected
 * again.
 */
export type AgentGithubGrant =
  | { state: 'not_connected' }
  | { state: 'broken'; reason: string }
  | ({ state: 'connected' } & Pick<
      GithubAppInstallationGrant,
      'permissions' | 'repositories'
    >);

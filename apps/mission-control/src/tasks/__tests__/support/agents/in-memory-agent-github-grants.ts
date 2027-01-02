import type { AgentGithubGrant } from '#src/agent-profiles/contracts/agent-github-grant.ts';
import type { AgentGithubGrants } from '#src/agent-profiles/services/agent-github-grants/agent-github-grants.ts';

/** One answer for every agent’s GitHub App: connected over `Acme/App` and `acme/web` until a test says otherwise. */
export class InMemoryAgentGithubGrants implements AgentGithubGrants {
  private answer: AgentGithubGrant | 'unreachable' =
    InMemoryAgentGithubGrants.covering(['Acme/App', 'acme/web']);

  /** Answers `answer` from now on. When it is `unreachable`, rejects as a failed connection to GitHub does, with status 500. */
  say(answer: AgentGithubGrant | 'unreachable'): void {
    this.answer = answer;
  }

  async of(): Promise<AgentGithubGrant> {
    if (this.answer === 'unreachable') {
      throw Object.assign(new Error('GitHub did not answer'), { status: 500 });
    }
    return this.answer;
  }

  static covering(repositories: string[]): AgentGithubGrant {
    return {
      state: 'connected',
      permissions: {
        contents: 'write',
        pullRequests: 'write',
        issues: 'write',
        organizationProjects: 'write',
      },
      repositories,
    };
  }
}

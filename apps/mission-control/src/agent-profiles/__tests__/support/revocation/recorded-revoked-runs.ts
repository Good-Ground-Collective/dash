import type {
  AnnounceRevocation,
  RevokedCredentialRuns,
} from '#src/agent-profiles/contracts/revoked-credential-runs.ts';
import type { UnlinkedAccountRuns } from '#src/connections/contracts/account-unlink/unlinked-account-runs.ts';

/** Stops no run, and records what it was asked to stop. */
export class RecordedRevokedRuns
  implements RevokedCredentialRuns, UnlinkedAccountRuns
{
  readonly revoked: string[] = [];

  async revokeTokens(props: {
    claudeTokenIds: readonly string[];
  }): Promise<AnnounceRevocation> {
    return this.record(`tokens ${props.claudeTokenIds.join(' ')}`);
  }

  async revokeAgentGithub(props: {
    agentProfileId: string;
  }): Promise<AnnounceRevocation> {
    return this.record(`agent ${props.agentProfileId}`);
  }

  async revokeGithubLink(props: {
    userId: string;
  }): Promise<AnnounceRevocation> {
    return this.record(`link ${props.userId}`);
  }

  private record(revoked: string): AnnounceRevocation {
    this.revoked.push(revoked);
    return async () => {};
  }
}

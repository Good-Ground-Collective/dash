import { ClaudeTokenFixtures } from '#src/agent-profiles/__tests__/support/claude-tokens/claude-token-fixtures.ts';
import { StubGithubAppMinting } from '#src/agent-profiles/__tests__/support/stub-github-app-minting.ts';
import { DrizzleAgentProfileRepository } from '#src/agent-profiles/repositories/agent-profiles/agent-profile-repository.ts';
import { CachedAgentInstallationTokens } from '#src/agent-profiles/services/agent-installation-tokens/agent-installation-tokens.ts';
import { StoredAgentRunCredentialIssuer } from '#src/agent-profiles/services/agent-run-credential-issuer/agent-run-credential-issuer.ts';
import { SealedClaudeTokenVault } from '#src/agent-profiles/services/claude-token-vault/claude-token-vault.ts';
import { CheckedRunClaudeTokens } from '#src/agent-profiles/services/run-claude-tokens/run-claude-tokens.ts';
import { DrizzleServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import type { RevocationWorld } from '#src/tasks/__tests__/support/revocation/revocation-world.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import type { BenchTaskRunCredentials } from '#src/tasks/contracts/bench-task-routes.ts';
import type { Task } from '#src/tasks/contracts/task.ts';
import { FencedRunCredentialRelease } from '#src/tasks/services/run-credential-release/run-credential-release.ts';
import { DrizzleWorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

/** The credential release over the world's records, as Ada's benches ask it for a run's secrets. */
export class RevocationRelease {
  static credentialsOf(
    world: RevocationWorld,
    run: Task,
  ): Promise<BenchTaskRunCredentials> {
    const { database, claudeTokens, tasks } = world.store;
    const runClaudeTokens = new CheckedRunClaudeTokens({
      tokens: claudeTokens.tokens,
      claudeTokens: new SealedClaudeTokenVault({
        tokens: claudeTokens.tokens,
        cipher: ClaudeTokenFixtures.cipher(),
      }),
      tokenRunReports: claudeTokens.runReports,
      workspaces: new DrizzleWorkspaceRepository({ database }),
    });
    const release = FencedRunCredentialRelease.on({
      jiraIssuer: { issue: async () => undefined },
      tasks,
      principals: new DrizzleServicePrincipalRepository({ database }),
      runClaudeTokens,
      ownedGithub: () => world.triggers.github,
      runCredentialIssuer: new StoredAgentRunCredentialIssuer({
        profiles: new DrizzleAgentProfileRepository({ database }),
        githubApps: world.triggers.apps,
        installationTokens: new CachedAgentInstallationTokens({
          vault: world.triggers.appKeys,
          apps: world.triggers.apps,
          minting: new StubGithubAppMinting(),
        }),
        claudeTokens: runClaudeTokens,
        loans: claudeTokens.selection,
      }),
    });
    return release.issue({
      workspaceId: foundingWorkspaceId,
      benchId: run.benchId ?? taskIds.deskBench,
      taskId: run.id,
      claimId: TaskQueueing.claimIdOf(run),
    });
  }
}

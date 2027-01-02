import { DrizzleJiraServiceAccountRepository } from '#src/connections/repositories/jira-service-accounts/jira-service-account-repository.ts';
import { DrizzleJiraSiteWebhookRepository } from '#src/connections/repositories/jira-site-webhooks/jira-site-webhook-repository.ts';
import { DrizzleJiraSiteRepository } from '#src/connections/repositories/jira-sites/jira-site-repository.ts';
import { DrizzleGithubGuestRepository } from '#src/connections/repositories/github-guests/github-guest-repository.ts';
import { DrizzleProjectsTokenRepository } from '#src/connections/repositories/projects-tokens/projects-token-repository.ts';
import { SealedGithubGuestVault } from '#src/connections/services/github-guest-vault/github-guest-vault.ts';
import { SealedJiraServiceAccountVault } from '#src/connections/services/jira-service-account-vault/jira-service-account-vault.ts';
import { SealedJiraSiteVault } from '#src/connections/services/jira-site-vault/jira-site-vault.ts';
import { SealedJiraWebhookVault } from '#src/connections/services/jira-webhook-vault/jira-webhook-vault.ts';
import { SealedProjectsTokenVault } from '#src/connections/services/projects-token-vault/projects-token-vault.ts';
import { AesGcmTokenCipher } from '#src/connections/services/token-cipher/token-cipher.ts';
import type { AppConfig } from '#src/platform/definitions/config/app-config.ts';
import type { Database } from '#src/platform/services/database/database.ts';

/** The connection vaults that seal tokens at rest. Each is null when its secret is unset, which turns that kind of token off. */
export class TokenVaults {
  readonly projectsTokens: SealedProjectsTokenVault | null;
  readonly jiraSites: SealedJiraSiteVault | null;
  /** Sealed with the Jira token secret. */
  readonly jiraServiceAccounts: SealedJiraServiceAccountVault | null;
  readonly githubGuests: SealedGithubGuestVault | null;
  /** Sealed with the Jira token secret. */
  readonly jiraWebhooks: SealedJiraWebhookVault | null;

  constructor(props: {
    database: Database;
    secrets: Pick<
      AppConfig,
      'projectsTokenSecret' | 'jiraTokenSecret' | 'githubGuestTokenSecret'
    >;
  }) {
    const { database, secrets } = props;
    const { projectsTokenSecret, jiraTokenSecret, githubGuestTokenSecret } =
      secrets;
    this.projectsTokens =
      projectsTokenSecret === null
        ? null
        : new SealedProjectsTokenVault({
            tokens: new DrizzleProjectsTokenRepository({ database }),
            cipher: new AesGcmTokenCipher({ secret: projectsTokenSecret }),
          });
    this.jiraSites =
      jiraTokenSecret === null
        ? null
        : new SealedJiraSiteVault({
            sites: new DrizzleJiraSiteRepository({ database }),
            cipher: new AesGcmTokenCipher({ secret: jiraTokenSecret }),
          });
    this.jiraWebhooks =
      jiraTokenSecret === null
        ? null
        : new SealedJiraWebhookVault({
            webhooks: new DrizzleJiraSiteWebhookRepository({ database }),
            cipher: new AesGcmTokenCipher({ secret: jiraTokenSecret }),
          });
    this.jiraServiceAccounts =
      jiraTokenSecret === null
        ? null
        : new SealedJiraServiceAccountVault({
            accounts: new DrizzleJiraServiceAccountRepository({ database }),
            cipher: new AesGcmTokenCipher({ secret: jiraTokenSecret }),
          });
    this.githubGuests =
      githubGuestTokenSecret === null
        ? null
        : new SealedGithubGuestVault({
            guests: new DrizzleGithubGuestRepository({ database }),
            cipher: new AesGcmTokenCipher({ secret: githubGuestTokenSecret }),
          });
  }

  /** The vaults the connections module takes, under the names it takes them by. */
  forConnections() {
    return {
      projectsTokenVault: this.projectsTokens,
      jiraSiteVault: this.jiraSites,
      jiraWebhookVault: this.jiraWebhooks,
      jiraServiceAccountVault: this.jiraServiceAccounts,
      githubGuestVault: this.githubGuests,
    };
  }
}

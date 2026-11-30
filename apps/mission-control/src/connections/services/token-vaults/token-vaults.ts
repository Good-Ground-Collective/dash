import { DrizzleJiraSiteRepository } from '#src/connections/repositories/jira-sites/jira-site-repository.ts';
import { DrizzleProjectsTokenRepository } from '#src/connections/repositories/projects-tokens/projects-token-repository.ts';
import { SealedJiraSiteVault } from '#src/connections/services/jira-site-vault/jira-site-vault.ts';
import { SealedProjectsTokenVault } from '#src/connections/services/projects-token-vault/projects-token-vault.ts';
import { AesGcmTokenCipher } from '#src/connections/services/token-cipher/token-cipher.ts';
import type { Database } from '#src/platform/services/database/database.ts';

/** The connection vaults that seal tokens at rest. Each is null when its secret is unset, which turns that kind of token off. */
export class TokenVaults {
  readonly projectsTokens: SealedProjectsTokenVault | null;
  readonly jiraSites: SealedJiraSiteVault | null;

  constructor(props: {
    database: Database;
    projectsTokenSecret: string | null;
    jiraTokenSecret: string | null;
  }) {
    const { database, projectsTokenSecret, jiraTokenSecret } = props;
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
  }
}

import { z } from 'zod';

import { FakeServiceAccountSignIn } from '#src/connections/__tests__/support/jira-service-accounts/fake-service-account-sign-in.ts';
import { FakeSitePermissionReader } from '#src/connections/__tests__/support/jira-service-accounts/fake-site-permission-reader.ts';
import { InMemoryJiraServiceAccountRepository } from '#src/connections/__tests__/support/jira-service-accounts/in-memory-jira-service-account-repository.ts';
import { SealedJiraServiceAccountVault } from '#src/connections/services/jira-service-account-vault/jira-service-account-vault.ts';
import { AesGcmTokenCipher } from '#src/connections/services/token-cipher/token-cipher.ts';

const jiraServiceAccountFakesPropsSchema = z.object({
  secret: z.string(),
});

/** The fake Atlassian and storage behind Jira service accounts. */
export class JiraServiceAccountFakes {
  readonly signIn = new FakeServiceAccountSignIn();
  readonly permissions = new FakeSitePermissionReader();
  readonly rows = new InMemoryJiraServiceAccountRepository();
  readonly vault: SealedJiraServiceAccountVault;

  constructor(props: z.input<typeof jiraServiceAccountFakesPropsSchema>) {
    const { secret } = jiraServiceAccountFakesPropsSchema.parse(props);
    this.vault = new SealedJiraServiceAccountVault({
      accounts: this.rows,
      cipher: new AesGcmTokenCipher({ secret }),
    });
  }
}

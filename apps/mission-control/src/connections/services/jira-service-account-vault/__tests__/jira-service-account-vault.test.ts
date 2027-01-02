import { describe, expect, it } from 'vitest';

import { JiraServiceAccountFakes } from '#src/connections/__tests__/support/jira-service-accounts/jira-service-account-fakes.ts';
import { JiraServiceAccountSecretUnreadableError } from '#src/connections/contracts/jira-service-accounts/jira-service-account-errors.ts';
import type { StoredJiraServiceAccount } from '#src/connections/repositories/jira-service-accounts/jira-service-account-repository.ts';

const workspaceId = 'synthetic-workspace';

class Accounts {
  static async held(
    fakes: JiraServiceAccountFakes,
    site: string,
  ): Promise<StoredJiraServiceAccount> {
    await fakes.vault.hold({
      workspaceId,
      site,
      cloudId: 'synthetic-cloud',
      baseUrl: 'https://api.atlassian.com/ex/jira/synthetic-cloud',
      clientId: 'synthetic-client-id',
      clientSecret: `synthetic-secret-of-${site}`,
      token: {
        accessToken: `synthetic-token-of-${site}`,
        expiresAt: new Date('2026-11-26T13:00:00.000Z'),
      },
      accountId: 'bot',
      accountName: 'Dash Bot',
      missingPermissions: [],
      checkedAt: new Date('2026-11-26T12:00:00.000Z'),
      addedBy: 'synthetic-user',
    });

    const account = await fakes.vault.find({ workspaceId, site });
    return account ?? expect.fail('Expected the held account');
  }
}

describe('SealedJiraServiceAccountVault', () => {
  it('does not open a secret or login copied from another account', async () => {
    const fakes = new JiraServiceAccountFakes({
      secret: 'synthetic-jira-token-secret-of-enough-length',
    });
    const from = await Accounts.held(fakes, 'from.atlassian.net');
    const into = await Accounts.held(fakes, 'into.atlassian.net');

    const moved = {
      ...into,
      sealedSecret: from.sealedSecret,
      sealedAccessToken: from.sealedAccessToken,
      accessTokenExpiresAt: from.accessTokenExpiresAt,
    };

    expect(() => fakes.vault.secret(moved)).toThrow(
      JiraServiceAccountSecretUnreadableError,
    );
    expect(fakes.vault.secretOpens(moved)).toBe(false);
    expect(fakes.vault.token(moved)).toBeNull();
  });
});

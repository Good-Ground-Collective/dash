import {
  GuestTokenForbiddenByOrganizationError,
  GuestTokenScopesMissingError,
  GuestTokenSsoRequiredError,
} from '@dash/integrations-core';
import { describe, expect, it } from 'vitest';

import {
  FakeGuestTokenInspector,
  fakeGuestInspection,
  fakeGuestOrganization,
  fakeGuestToken,
  InMemoryGithubGuestRepository,
} from '#src/connections/__tests__/support/github-guest/github-guest-support.ts';
import { WindowGithubGuestThrottle } from '#src/connections/services/github-guest-throttle/github-guest-throttle.ts';
import { SealedGithubGuestVault } from '#src/connections/services/github-guest-vault/github-guest-vault.ts';
import { VaultedGithubGuests } from '#src/connections/services/github-guests/github-guests.ts';
import { AesGcmTokenCipher } from '#src/connections/services/token-cipher/token-cipher.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const ada = '00000000-0000-4000-8000-00000000000a';

class Guests {
  readonly inspector = new FakeGuestTokenInspector();
  readonly rows = new InMemoryGithubGuestRepository();
  readonly guests = new VaultedGithubGuests({
    vault: new SealedGithubGuestVault({
      guests: this.rows,
      cipher: new AesGcmTokenCipher({
        secret: 'github-guest-secret-that-is-at-least-32-characters',
      }),
    }),
    inspector: this.inspector,
    throttle: new WindowGithubGuestThrottle({
      windowSeconds: 60,
      perPerson: 100,
    }),
  });

  add(token = fakeGuestToken) {
    return this.guests.add({
      userId: ada,
      workspaceId: foundingWorkspaceId,
      organization: fakeGuestOrganization,
      token,
    });
  }
}

describe('VaultedGithubGuests refusing a token', () => {
  it('refuses a fine-grained token, saying Dash needs a classic one because fine-grained tokens cannot read checks', async () => {
    const guests = new Guests();
    guests.inspector.inspections.set('github_pat_fine_synthetic', {
      ...fakeGuestInspection,
      fineGrained: true,
      readsPrivateRepositories: false,
    });

    await expect(guests.add('github_pat_fine_synthetic')).rejects.toMatchObject(
      {
        reason: 'fine-grained',
        message: expect.stringMatching(
          /classic.*fine-grained tokens.*check results/u,
        ),
      },
    );
    expect(guests.rows.rows.size).toBe(0);
  });

  it('refuses a classic token that reaches none of the private repositories, keeping the wrong-organization reason', async () => {
    const guests = new Guests();
    guests.inspector.inspections.set('ghp_elsewhere_synthetic', {
      ...fakeGuestInspection,
      readsPrivateRepositories: false,
    });

    await expect(guests.add('ghp_elsewhere_synthetic')).rejects.toMatchObject({
      reason: 'wrong-organization',
      message: expect.stringContaining('private repositories of acme-widgets'),
    });
    expect(guests.rows.rows.size).toBe(0);
  });
});

describe('VaultedGithubGuests refusing a token for its scopes', () => {
  it.each([
    [['read:org'], 'lacks the read:org scope'],
    [['repo', 'read:org'], 'lacks the repo and read:org scopes'],
  ])('refuses a token missing %j, naming it', async (missing, message) => {
    const guests = new Guests();
    guests.inspector.failures.set(
      fakeGuestToken,
      new GuestTokenScopesMissingError({ provider: 'github', missing }),
    );

    await expect(guests.add()).rejects.toMatchObject({
      reason: 'missing-scope',
      message: expect.stringContaining(message),
    });
    expect(guests.rows.rows.size).toBe(0);
  });
});

describe('VaultedGithubGuests refusing a token the organization turns away', () => {
  it('refuses a token the organization forbids by policy, naming the organization', async () => {
    const guests = new Guests();
    guests.inspector.failures.set(
      fakeGuestToken,
      new GuestTokenForbiddenByOrganizationError({
        provider: 'github',
        organization: fakeGuestOrganization,
        reason:
          'The organization forbids access via a personal access token (classic).',
      }),
    );

    await expect(guests.add()).rejects.toMatchObject({
      reason: 'organization-forbids',
      message: expect.stringContaining(fakeGuestOrganization),
    });
    expect(guests.rows.rows.size).toBe(0);
  });

  it('refuses a token not authorized for single sign-on, giving the instruction and the link GitHub returns', async () => {
    const guests = new Guests();
    guests.inspector.failures.set(
      fakeGuestToken,
      new GuestTokenSsoRequiredError({
        provider: 'github',
        organization: fakeGuestOrganization,
        authorizeUrl: 'https://github.com/orgs/acme-widgets/sso?token=fake',
      }),
    );

    await expect(guests.add()).rejects.toMatchObject({
      reason: 'sso-required',
      message: expect.stringContaining(
        'Authorize this token for acme-widgets single sign-on on GitHub at https://github.com/orgs/acme-widgets/sso?token=fake',
      ),
    });
    expect(guests.rows.rows.size).toBe(0);
  });

  it('still gives the instruction when GitHub names no link', async () => {
    const guests = new Guests();
    guests.inspector.failures.set(
      fakeGuestToken,
      new GuestTokenSsoRequiredError({
        provider: 'github',
        organization: fakeGuestOrganization,
        authorizeUrl: null,
      }),
    );

    await expect(guests.add()).rejects.toMatchObject({
      message: expect.stringContaining(
        'Authorize this token for acme-widgets single sign-on on GitHub',
      ),
    });
  });
});

describe('VaultedGithubGuests warning about extra scopes', () => {
  it('adds a token with extra scopes and names them in a warning', async () => {
    const guests = new Guests();
    guests.inspector.inspections.set(fakeGuestToken, {
      ...fakeGuestInspection,
      extraScopes: ['workflow', 'gist'],
    });

    const added = await guests.add();

    expect(added.warning).toContain('workflow, gist');
    expect(JSON.stringify(added)).not.toContain(fakeGuestToken);
    expect(guests.rows.rows.size).toBe(1);
  });

  it('does not warn about a token with only the scopes Dash needs', async () => {
    const guests = new Guests();

    expect((await guests.add()).warning).toBeNull();
  });
});

describe('VaultedGithubGuests review access', () => {
  it('lists a token as unknown until a review attempt records what GitHub answered, and as unknown again once it is added anew', async () => {
    const guests = new Guests();
    const first = await guests.add();

    await guests.rows.recordReviewAccess({
      connectionId: first.id,
      access: 'missing',
      at: new Date(),
    });
    const afterAttempt = await guests.guests.list({
      workspaceId: foundingWorkspaceId,
    });
    await guests.guests.remove({
      userId: ada,
      workspaceId: foundingWorkspaceId,
      connectionId: first.id,
    });
    const second = await guests.add();

    expect(first.reviewAccess).toBe('unknown');
    expect(afterAttempt.guests[0]?.reviewAccess).toBe('missing');
    expect(second.reviewAccess).toBe('unknown');
  });
});

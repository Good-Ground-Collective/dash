import { describe, expect, it } from 'vitest';

import {
  AcmeWidgetsDefaultBranches,
  organization,
} from '#src/services/github-guest/__tests__/support/acme-widgets-default-branches.ts';

const { coversStorefront } = AcmeWidgetsDefaultBranches;

describe('GithubGuestActivityFeed default branch repositories the token cannot read', () => {
  it('says why a head whose checks the token is refused cannot be read', async () => {
    const acme = new AcmeWidgetsDefaultBranches([
      { name: 'storefront', refusedChecks: true },
    ]);

    const activity = await acme.read({ covers: coversStorefront });

    expect(activity.repositories).toMatchObject([
      {
        externalId: 'R_storefront',
        unreadableReason: expect.stringContaining('check runs or statuses'),
      },
    ]);
  });

  it('leaves a repository whose checks were read without a reason', async () => {
    const acme = new AcmeWidgetsDefaultBranches(
      AcmeWidgetsDefaultBranches.standings(),
    );

    const activity = await acme.read({ covers: coversStorefront });

    for (const repository of activity.repositories) {
      expect(repository.unreadableReason).toBeNull();
    }
  });

  it('keeps a repository the token cannot see by name, with the reason, instead of dropping it', async () => {
    const acme = new AcmeWidgetsDefaultBranches([]);
    acme.github.on({
      method: 'GET',
      path: `/repos/${organization}/vault`,
      reply: { status: 404, body: { message: 'Not Found' } },
    });

    const activity = await acme.read({ watched: [`${organization}/vault`] });

    expect(activity.defaultBranches).toEqual([]);
    expect(activity.repositories).toMatchObject([
      {
        fullName: `${organization}/vault`,
        url: `https://github.com/${organization}/vault`,
        defaultBranch: null,
        unreadableReason: expect.stringContaining('no such repository'),
      },
    ]);
  });
});

describe('GithubGuestActivityFeed default branch repositories refused by name', () => {
  it('points at single sign-on when GitHub refuses a repository outright', async () => {
    const acme = new AcmeWidgetsDefaultBranches([]);
    acme.github.on({
      method: 'GET',
      path: `/repos/${organization}/vault`,
      reply: { status: 403, body: { message: 'Resource protected by SSO' } },
    });

    const activity = await acme.read({ watched: [`${organization}/vault`] });

    expect(activity.repositories).toMatchObject([
      { unreadableReason: expect.stringContaining('single sign-on') },
    ]);
  });

  it('says why a listed repository whose default branch the token cannot read is unreadable', async () => {
    const acme = new AcmeWidgetsDefaultBranches([{ name: 'storefront' }]);
    acme.github.on({
      method: 'GET',
      path: `/repos/${organization}/storefront/branches/main`,
      reply: { status: 404, body: { message: 'Not Found' } },
    });

    const activity = await acme.read({ covers: coversStorefront });

    expect(activity.defaultBranches).toEqual([]);
    expect(activity.repositories).toMatchObject([
      {
        externalId: 'R_storefront',
        unreadableReason: expect.stringContaining('default branch'),
      },
    ]);
  });
});

import type { AuthContext } from 'better-auth';
import { describe, expect, it } from 'vitest';

import { ServiceAccountHarness } from '#src/auth/__tests__/support/service-account-harness.ts';
import {
  type CreatedServiceAccount,
  type NewServiceAccount,
  serviceAccountListSchema,
} from '#src/auth/contracts/service-account.ts';
import {
  ApiKeyNotFoundError,
  ServiceAccountNotFoundError,
} from '#src/auth/errors.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const studioBench: NewServiceAccount = {
  kind: 'bench',
  name: 'Studio Mac',
  benchId: 'studio-mac',
  description: 'The desk machine',
  scopes: ['heartbeat:write'],
};

/** Ada's workspace holding one account with one key, a colleague in it, and Grace who works elsewhere. */
class TwoWorkspaces {
  static async start() {
    const harness = new ServiceAccountHarness();
    const ada = await harness.signIn();
    const colleague = await harness.signIn({ email: 'linus@example.com' });
    const stranger = await harness.memberOfAnotherWorkspace();
    const created = await harness.createAccount({
      cookie: ada,
      account: studioBench,
    });
    return { harness, ada, colleague, stranger, created };
  }

  /** Every change to an existing account or key, as the owner endpoints take them. */
  static changes(created: CreatedServiceAccount) {
    const serviceAccountId = created.serviceAccount.id;
    return [
      {
        path: '/service-accounts/update',
        method: 'patch' as const,
        body: {
          serviceAccountId,
          name: 'Renamed',
          description: 'Changed',
          scopes: ['heartbeat:write'],
        },
      },
      {
        path: '/service-accounts/keys/create',
        method: 'post' as const,
        body: { serviceAccountId },
      },
      {
        path: '/service-accounts/keys/revoke',
        method: 'post' as const,
        body: { keyId: created.apiKey.key.id },
      },
      {
        path: '/service-accounts/revoke',
        method: 'post' as const,
        body: { serviceAccountId },
      },
    ];
  }

  static async listed(harness: ServiceAccountHarness, cookie: string) {
    const response = await harness.get({
      path: '/service-accounts/list',
      cookie,
    });
    return serviceAccountListSchema.parse(await response.json())
      .serviceAccounts;
  }

  /** The status and error code of each change made with `cookie`. */
  static async attempted(
    harness: ServiceAccountHarness,
    cookie: string,
    created: CreatedServiceAccount,
  ): Promise<{ status: number; body: unknown }[]> {
    const answers = [];
    for (const change of TwoWorkspaces.changes(created)) {
      const response = await harness[change.method]({ ...change, cookie });
      answers.push({ status: response.status, body: await response.json() });
    }
    return answers;
  }

  static async context(harness: ServiceAccountHarness): Promise<AuthContext> {
    return harness.auth.identity.auth.$context;
  }
}

describe('service account endpoints across workspaces', () => {
  it('gives a member of another workspace nothing to list and not found for every change, leaving the account and key as they were', async () => {
    const { harness, ada, stranger, created } = await TwoWorkspaces.start();

    const answers = await TwoWorkspaces.attempted(harness, stranger, created);

    expect(await TwoWorkspaces.listed(harness, stranger)).toEqual([]);
    expect(answers).toMatchObject([
      { status: 404, body: { code: 'SERVICE_ACCOUNT_NOT_FOUND' } },
      { status: 404, body: { code: 'SERVICE_ACCOUNT_NOT_FOUND' } },
      { status: 404, body: { code: 'API_KEY_NOT_FOUND' } },
      { status: 404, body: { code: 'SERVICE_ACCOUNT_NOT_FOUND' } },
    ]);
    expect(await TwoWorkspaces.listed(harness, ada)).toEqual([
      { ...created.serviceAccount, keys: [created.apiKey.key] },
    ]);
  });

  it('lets a second member of the workspace list, edit, issue and revoke them', async () => {
    const { harness, colleague, created } = await TwoWorkspaces.start();
    const listed = await TwoWorkspaces.listed(harness, colleague);

    const answers = await TwoWorkspaces.attempted(harness, colleague, created);

    expect(listed.map((account) => account.id)).toEqual([
      created.serviceAccount.id,
    ]);
    expect(answers.map((answer) => answer.status)).toEqual([
      200, 200, 200, 200,
    ]);
    expect(harness.repository.principals.size).toBe(0);
  });
});

describe('service account endpoints without a workspace to act in', () => {
  it.each(['has left the workspace their session names', 'is in none'])(
    'refuses someone who %s, changing nothing',
    async (situation) => {
      const { harness, colleague, created } = await TwoWorkspaces.start();
      const cookie =
        situation === 'is in none'
          ? await harness.signIn({
              email: 'eve@example.com',
              inNoWorkspace: true,
            })
          : colleague;
      await TwoWorkspaces.listed(harness, colleague);
      const leaver = harness.personIdOf({ email: 'linus@example.com' });
      harness.tables.workspaceMember.splice(
        harness.tables.workspaceMember.findIndex(
          (member) => member.userId === leaver,
        ),
        1,
      );

      const list = await harness.get({
        path: '/service-accounts/list',
        cookie,
      });
      const create = await harness.post({
        path: '/service-accounts/create',
        cookie,
        body: { ...studioBench, benchId: 'another-mac' },
      });
      const answers = await TwoWorkspaces.attempted(harness, cookie, created);

      expect([list, create, ...answers].map((answer) => answer.status)).toEqual(
        [409, 409, 409, 409, 409, 409],
      );
      expect(harness.repository.principals.size).toBe(1);
      expect(harness.tables.apikey).toHaveLength(1);
    },
  );
});

describe('OwnedServiceAccounts in another workspace', () => {
  it('reports the account and key as not found', async () => {
    const { harness, created } = await TwoWorkspaces.start();
    const accounts = harness.auth.serviceAccounts;
    const elsewhere = {
      context: await TwoWorkspaces.context(harness),
      workspaceId: '00000000-0000-4000-8000-00000000000c',
    };
    const serviceAccountId = created.serviceAccount.id;

    await expect(accounts.list(elsewhere)).resolves.toEqual({
      serviceAccounts: [],
    });
    await expect(
      accounts.update({
        ...elsewhere,
        input: {
          serviceAccountId,
          name: 'Renamed',
          description: 'Changed',
          scopes: ['heartbeat:write'],
        },
      }),
    ).rejects.toBeInstanceOf(ServiceAccountNotFoundError);
    await expect(
      accounts.issueKey({ ...elsewhere, input: { serviceAccountId } }),
    ).rejects.toBeInstanceOf(ServiceAccountNotFoundError);
    await expect(
      accounts.revokeAccount({ ...elsewhere, serviceAccountId }),
    ).rejects.toBeInstanceOf(ServiceAccountNotFoundError);
    await expect(
      accounts.revokeKey({ ...elsewhere, keyId: created.apiKey.key.id }),
    ).rejects.toBeInstanceOf(ApiKeyNotFoundError);
    await expect(
      accounts.list({ ...elsewhere, workspaceId: foundingWorkspaceId }),
    ).resolves.toEqual({
      serviceAccounts: [
        { ...created.serviceAccount, keys: [created.apiKey.key] },
      ],
    });
  });
});

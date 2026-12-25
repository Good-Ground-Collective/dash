import type { AuthContext, BetterAuthPlugin } from 'better-auth';
import { createAuthEndpoint, sessionMiddleware } from 'better-auth/api';

import {
  apiKeyRefSchema,
  newApiKeySchema,
  newServiceAccountSchema,
  serviceAccountChangesSchema,
  serviceAccountRefSchema,
} from '#src/auth/contracts/service-account.ts';
import { NoActiveWorkspaceError } from '#src/auth/services/session-owner/session-owner-errors.ts';
import type { ServiceAccounts } from '#src/auth/services/service-accounts/service-accounts.ts';
import type { SessionOwner } from '#src/auth/services/session-owner/session-owner.ts';

const managing = 'manage service accounts';

/**
 * The owner-facing API under `/api/auth/service-accounts`, as Better Auth endpoints so the origin
 * check and session cookie apply. People only. Listing needs any session; creating, editing, issuing and
 * revoking need a passkey sign-in from the fresh window, as passkey changes do. A new account
 * belongs to the workspace the person is acting in.
 */
export class ServiceAccountEndpoints {
  readonly plugin: BetterAuthPlugin;
  private readonly serviceAccounts: ServiceAccounts;
  private readonly sessionOwner: SessionOwner;

  constructor(props: {
    serviceAccounts: ServiceAccounts;
    sessionOwner: SessionOwner;
  }) {
    this.serviceAccounts = props.serviceAccounts;
    this.sessionOwner = props.sessionOwner;
    this.plugin = {
      id: 'service-accounts',
      endpoints: {
        ...this.reads(),
        ...this.accountChanges(),
        ...this.keyChanges(),
      },
    };
  }

  private reads(): NonNullable<BetterAuthPlugin['endpoints']> {
    return {
      listServiceAccounts: createAuthEndpoint(
        '/service-accounts/list',
        { method: 'GET', use: [sessionMiddleware] },
        async (context) =>
          context.json(
            await this.serviceAccounts.list({
              context: context.context,
              ownerUserId: this.owner(context.context.session),
            }),
          ),
      ),
    };
  }

  private accountChanges(): NonNullable<BetterAuthPlugin['endpoints']> {
    const use = [sessionMiddleware];
    return {
      createServiceAccount: createAuthEndpoint(
        '/service-accounts/create',
        { method: 'POST', body: newServiceAccountSchema, use },
        async (context) =>
          context.json(
            await this.serviceAccounts.create({
              context: context.context,
              ownerUserId: this.freshOwner(context.context.session),
              workspaceId: await this.activeWorkspace(context.context),
              input: context.body,
            }),
          ),
      ),
      updateServiceAccount: createAuthEndpoint(
        '/service-accounts/update',
        { method: 'PATCH', body: serviceAccountChangesSchema, use },
        async (context) =>
          context.json(
            await this.serviceAccounts.update({
              context: context.context,
              ownerUserId: this.freshOwner(context.context.session),
              input: context.body,
            }),
          ),
      ),
      revokeServiceAccount: createAuthEndpoint(
        '/service-accounts/revoke',
        { method: 'POST', body: serviceAccountRefSchema, use },
        async (context) => {
          await this.serviceAccounts.revokeAccount({
            context: context.context,
            ownerUserId: this.freshOwner(context.context.session),
            serviceAccountId: context.body.serviceAccountId,
          });
          return context.json({ success: true });
        },
      ),
    };
  }

  private keyChanges(): NonNullable<BetterAuthPlugin['endpoints']> {
    const use = [sessionMiddleware];
    return {
      createServiceAccountKey: createAuthEndpoint(
        '/service-accounts/keys/create',
        { method: 'POST', body: newApiKeySchema, use },
        async (context) =>
          context.json(
            await this.serviceAccounts.issueKey({
              context: context.context,
              ownerUserId: this.freshOwner(context.context.session),
              input: context.body,
            }),
          ),
      ),
      revokeServiceAccountKey: createAuthEndpoint(
        '/service-accounts/keys/revoke',
        { method: 'POST', body: apiKeyRefSchema, use },
        async (context) => {
          await this.serviceAccounts.revokeKey({
            context: context.context,
            ownerUserId: this.freshOwner(context.context.session),
            keyId: context.body.keyId,
          });
          return context.json({ success: true });
        },
      ),
    };
  }

  private async activeWorkspace(
    context: AuthContext & { session: AuthContext['session'] },
  ): Promise<string> {
    const workspaceId = await this.sessionOwner.workspaceOf({
      context,
      session: context.session,
      action: managing,
    });
    if (workspaceId === null) {
      throw new NoActiveWorkspaceError();
    }
    return workspaceId;
  }

  private owner(session: AuthContext['session']): string {
    return this.sessionOwner.person({ session, action: managing });
  }

  /** The signed-in person's id, once their sign-in is fresh enough to change credentials. */
  private freshOwner(session: AuthContext['session']): string {
    return this.sessionOwner.freshPerson({ session, action: managing });
  }
}

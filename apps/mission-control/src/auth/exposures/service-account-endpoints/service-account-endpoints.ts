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
 * The API people call under `/api/auth/service-accounts`, as Better Auth endpoints so the origin
 * check and session cookie apply. People only, over the accounts of the workspace their session is
 * acting in. Listing needs any session; creating, editing, issuing and revoking need a passkey
 * sign-in from the fresh window, as passkey changes do.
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
              workspaceId: await this.activeWorkspace(context.context),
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
              ownerUserId: this.freshPerson(context.context.session),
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
              workspaceId: await this.freshWorkspace(context.context),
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
            workspaceId: await this.freshWorkspace(context.context),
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
              workspaceId: await this.freshWorkspace(context.context),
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
            workspaceId: await this.freshWorkspace(context.context),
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

  /** The active workspace, once the person's sign-in is fresh enough to change credentials. A stale sign-in is refused before the workspace is looked up. */
  private async freshWorkspace(
    context: AuthContext & { session: AuthContext['session'] },
  ): Promise<string> {
    this.freshPerson(context.session);
    return this.activeWorkspace(context);
  }

  /** The signed-in person's id, once their sign-in is fresh enough to change credentials. */
  private freshPerson(session: AuthContext['session']): string {
    return this.sessionOwner.freshPerson({ session, action: managing });
  }
}

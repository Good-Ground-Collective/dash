import type { AuthContext, BetterAuthPlugin } from 'better-auth';
import { createAuthEndpoint, sessionMiddleware } from 'better-auth/api';
import { deleteSessionCookie } from 'better-auth/cookies';

import {
  deviceListResponseSchema,
  mintDeviceTokenRequestSchema,
  mintDeviceTokenResponseSchema,
  revokeDeviceRequestSchema,
} from '#src/auth/contracts/device-sign-in.ts';
import { SessionAlreadySpentError } from '#src/auth/exposures/device-sign-in-endpoints/device-sign-in-errors.ts';
import {
  DeviceNotFoundError,
  DeviceTokenMissingError,
  DeviceTokenRejectedError,
} from '#src/auth/errors.ts';
import type { DeviceRegistry } from '#src/auth/services/device-registry/device-registry.ts';
import { deviceBearerPattern } from '#src/auth/services/identity/identity.ts';
import type { SessionOwner } from '#src/auth/services/session-owner/session-owner.ts';

type Endpoints = NonNullable<BetterAuthPlugin['endpoints']>;

/** The part of the device registry these endpoints use. */
export type DeviceSignInRegistry = Pick<
  DeviceRegistry,
  'issue' | 'verify' | 'switchWorkspace' | 'listFor' | 'revoke' | 'signOut'
>;

/**
 * A phone's device tokens under `/api/auth/device-tokens`. `mint` swaps a person's passkey
 * sign-in from the last few minutes for a device token, and ends that cookie session, so a browser
 * that mints loses its own sign-in. The phone starts in the workspace that sign-in was in. `list` and `revoke` serve the web Devices panel by cookie, and
 * `revoke` needs the usual fresh sign-in. `sign-out` is how a phone leaves with only its bearer: no
 * cookie, so no `Origin`. Endpoint keys are named for what they do because every plugin shares
 * one `auth.api` namespace, where `deviceToken` already belongs to the bench device flow.
 */
export class DeviceSignInEndpoints {
  readonly plugins: readonly BetterAuthPlugin[];
  private readonly deviceRegistry: DeviceSignInRegistry;
  private readonly sessionOwner: SessionOwner;
  private readonly mintOwner: SessionOwner;

  constructor(props: {
    deviceRegistry: DeviceSignInRegistry;
    sessionOwner: SessionOwner;
    mintOwner: SessionOwner;
  }) {
    this.deviceRegistry = props.deviceRegistry;
    this.sessionOwner = props.sessionOwner;
    this.mintOwner = props.mintOwner;
    this.plugins = [
      {
        id: 'device-sign-in',
        endpoints: {
          ...this.mint(),
          ...this.reads(),
          ...this.revoke(),
          ...this.signOut(),
        },
      },
    ];
  }

  /** The session is the single-use gate: mint claims it before issuing, so a racing mint finds nothing to claim and a failed delete never leaves a token behind. */
  private mint(): Endpoints {
    return {
      mintDeviceToken: createAuthEndpoint(
        '/device-tokens/mint',
        {
          method: 'POST',
          body: mintDeviceTokenRequestSchema,
          use: [sessionMiddleware],
          metadata: { noStore: true },
        },
        async (context) => {
          const personId = this.mintOwner.freshPerson({
            session: context.context.session,
            action: 'add a device',
          });
          const workspaceId = await this.mintOwner.workspaceOf({
            context: context.context,
            session: context.context.session,
            action: 'add a device',
          });
          const claimed = await context.context.adapter.deleteMany({
            model: 'session',
            where: [
              {
                field: 'token',
                value: context.context.session.session.token,
              },
            ],
          });
          if (claimed === 0) {
            throw new SessionAlreadySpentError();
          }
          deleteSessionCookie(context);

          const issued = await this.deviceRegistry.issue({
            personId,
            workspaceId,
            name: context.body.name,
            platform: context.body.platform,
          });

          context.setHeader('Cache-Control', 'no-store');
          context.setHeader('Pragma', 'no-cache');
          return context.json(
            mintDeviceTokenResponseSchema.encode({
              token: issued.token,
              device: issued,
            }),
          );
        },
      ),
    };
  }

  private reads(): Endpoints {
    return {
      listDeviceTokens: createAuthEndpoint(
        '/device-tokens/list',
        { method: 'GET', use: [sessionMiddleware] },
        async (context) => {
          const devices = await this.deviceRegistry.listFor({
            personId: this.owner(context.context.session),
          });
          return context.json(deviceListResponseSchema.encode({ devices }));
        },
      ),
    };
  }

  private revoke(): Endpoints {
    return {
      revokeDeviceToken: createAuthEndpoint(
        '/device-tokens/revoke',
        {
          method: 'POST',
          body: revokeDeviceRequestSchema,
          use: [sessionMiddleware],
        },
        async (context) => {
          const revoked = await this.deviceRegistry.revoke({
            personId: this.sessionOwner.freshPerson({
              session: context.context.session,
              action: 'manage devices',
            }),
            deviceId: context.body.deviceId,
          });
          if (!revoked) {
            throw new DeviceNotFoundError();
          }
          return context.json({ success: true });
        },
      ),
    };
  }

  private signOut(): Endpoints {
    return {
      signOutDeviceToken: createAuthEndpoint(
        '/device-tokens/sign-out',
        { method: 'POST' },
        async (context) => {
          const token = deviceBearerPattern.exec(
            context.headers?.get('authorization') ?? '',
          )?.[1];
          if (token === undefined) {
            throw new DeviceTokenMissingError();
          }

          if (!(await this.deviceRegistry.signOut({ token }))) {
            throw new DeviceTokenRejectedError();
          }

          return context.json({ success: true });
        },
      ),
    };
  }

  private owner(session: AuthContext['session']): string {
    return this.sessionOwner.person({ session, action: 'manage devices' });
  }
}

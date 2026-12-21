import type { AuthContext, BetterAuthPlugin } from 'better-auth';
import { createAuthEndpoint, sessionMiddleware } from 'better-auth/api';
import { deleteSessionCookie } from 'better-auth/cookies';

import {
  deviceListResponseSchema,
  mintDeviceTokenRequestSchema,
  mintDeviceTokenResponseSchema,
  revokeDeviceRequestSchema,
} from '#src/auth/contracts/device-tokens.ts';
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
  'issue' | 'verify' | 'listFor' | 'revoke'
>;

/**
 * A phone's device tokens under `/api/auth/device-tokens`. `mint` swaps a person's passkey
 * sign-in from the last few minutes for a device token, and ends that cookie session, so a browser
 * that mints loses its own sign-in. `list` and `revoke` serve the web Devices panel by cookie, and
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
          const issued = await this.deviceRegistry.issue({
            personId,
            name: context.body.name,
            platform: context.body.platform,
          });

          await context.context.internalAdapter.deleteSession(
            context.context.session.session.token,
          );
          deleteSessionCookie(context);

          context.setHeader('Cache-Control', 'no-store');
          context.setHeader('Pragma', 'no-cache');
          return context.json(
            mintDeviceTokenResponseSchema.parse({
              token: issued.token,
              device: {
                id: issued.id,
                name: issued.name,
                platform: issued.platform,
                createdAt: issued.createdAt.toISOString(),
              },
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
          return context.json(
            deviceListResponseSchema.parse({
              devices: devices.map((device) => ({
                id: device.id,
                name: device.name,
                platform: device.platform,
                tokenStart: device.tokenStart,
                createdAt: device.createdAt.toISOString(),
                lastUsedAt: device.lastUsedAt?.toISOString() ?? null,
              })),
            }),
          );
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

          const device = await this.deviceRegistry.verify({ token });
          if (device === null) {
            throw new DeviceTokenRejectedError();
          }

          await this.deviceRegistry.revoke(device);
          return context.json({ success: true });
        },
      ),
    };
  }

  private owner(session: AuthContext['session']): string {
    return this.sessionOwner.person({ session, action: 'manage devices' });
  }
}

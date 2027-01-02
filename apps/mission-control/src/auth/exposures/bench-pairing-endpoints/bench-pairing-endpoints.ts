import type { BetterAuthPlugin } from 'better-auth';
import {
  createAuthEndpoint,
  createAuthMiddleware,
  sessionMiddleware,
} from 'better-auth/api';
import { deviceAuthorization } from 'better-auth/plugins/device-authorization';
import { z } from 'zod';

import {
  benchApprovalSchema,
  benchDecisionSchema,
  keyRequestSchema,
} from '#src/auth/contracts/bench-pairing.ts';
import { NoActiveWorkspaceError } from '#src/auth/services/session-owner/session-owner-errors.ts';
import { DeviceEndpointClosedError } from '#src/auth/services/bench-pairing/bench-pairing-errors.ts';
import type { BenchPairing } from '#src/auth/services/bench-pairing/bench-pairing.ts';
import { DaemonBenchPairingGrant } from '#src/auth/services/bench-pairing/bench-pairing-grant.ts';
import type { SessionOwner } from '#src/auth/services/session-owner/session-owner.ts';
import { webOriginSchema } from '#src/platform/definitions/config/web-address-schemas.ts';

export const benchPairingEndpointsPropsSchema = z.object({
  webOrigin: webOriginSchema.describe(
    'Where people approve a bench: the code is entered at `/pair` on it.',
  ),
  pollIntervalSeconds: z
    .number()
    .int()
    .positive()
    .default(5)
    .describe('How often a bench may ask whether its code was approved.'),
});

export type BenchPairingEndpointsProps = z.input<
  typeof benchPairingEndpointsPropsSchema
>;

/** The device-authorization plugin's endpoints that skip the passkey check Dash needs, or would hand a bench's code a web session. Over HTTP they answer 404. */
const closedDevicePaths: ReadonlySet<string> = new Set([
  '/device',
  '/device/approve',
  '/device/deny',
  '/device/token',
]);

const approving = 'approve a bench';

/**
 * Bench pairing under `/api/auth`. A bench asks the device-authorization plugin for a code at
 * `/device/code`. A person claims it at `/bench-pairing/claim`, a `POST` because claiming
 * changes who may decide the code, then approves it at `/bench-pairing/approve`, which needs a
 * passkey sign-in from the fresh window, as creating a service account does. The bench collects
 * its key at `/bench-pairing/key`. The plugin's other endpoints are closed to HTTP, because they
 * would approve a code with any session or exchange one for a web session. Each new code request
 * clears the codes that have expired.
 */
export class BenchPairingEndpoints {
  readonly plugins: readonly BetterAuthPlugin[];
  private readonly pairing: BenchPairing;
  private readonly sessionOwner: SessionOwner;

  constructor(
    props: {
      pairing: BenchPairing;
      sessionOwner: SessionOwner;
    } & BenchPairingEndpointsProps,
  ) {
    const settings = benchPairingEndpointsPropsSchema.parse(props);
    this.pairing = props.pairing;
    this.sessionOwner = props.sessionOwner;
    this.plugins = [
      deviceAuthorization({
        grant: new DaemonBenchPairingGrant(),
        expiresIn: '15m',
        interval: `${settings.pollIntervalSeconds}s`,
        verificationUri: new URL('/pair', settings.webOrigin).toString(),
      }),
      {
        id: 'bench-pairing-policy',
        hooks: {
          before: [
            {
              matcher: (context) => context.path === '/device/code',
              handler: createAuthMiddleware(async (context) => {
                await this.pairing.clearExpired({ context: context.context });
              }),
            },
            {
              matcher: (context) => closedDevicePaths.has(context.path ?? ''),
              handler: createAuthMiddleware(async (context) => {
                if (context.request !== undefined) {
                  throw new DeviceEndpointClosedError();
                }
              }),
            },
          ],
        },
      },
      {
        id: 'bench-pairing',
        endpoints: { ...this.people(), ...this.benches() },
      },
    ];
  }

  private people(): NonNullable<BetterAuthPlugin['endpoints']> {
    const use = [sessionMiddleware];
    return {
      claimBenchPairing: createAuthEndpoint(
        '/bench-pairing/claim',
        { method: 'POST', body: benchDecisionSchema, use },
        async (context) =>
          context.json(
            await this.pairing.claim({
              context: context.context,
              personId: this.sessionOwner.person({
                session: context.context.session,
                action: approving,
              }),
              userCode: context.body.userCode,
            }),
          ),
      ),
      approveBenchPairing: createAuthEndpoint(
        '/bench-pairing/approve',
        { method: 'POST', body: benchApprovalSchema, use },
        async (context) => {
          const personId = this.sessionOwner.freshPerson({
            session: context.context.session,
            action: approving,
          });
          const workspaceId = await this.sessionOwner.workspaceOf({
            context: context.context,
            session: context.context.session,
            action: approving,
          });
          if (workspaceId === null) {
            throw new NoActiveWorkspaceError();
          }
          await this.pairing.approve({
            context: context.context,
            personId,
            workspaceId,
            input: context.body,
          });
          return context.json({ success: true });
        },
      ),
      denyBenchPairing: createAuthEndpoint(
        '/bench-pairing/deny',
        { method: 'POST', body: benchDecisionSchema, use },
        async (context) => {
          await this.pairing.deny({
            context: context.context,
            personId: this.sessionOwner.person({
              session: context.context.session,
              action: approving,
            }),
            userCode: context.body.userCode,
          });
          return context.json({ success: true });
        },
      ),
    };
  }

  private benches(): NonNullable<BetterAuthPlugin['endpoints']> {
    return {
      collectBenchKey: createAuthEndpoint(
        '/bench-pairing/key',
        { method: 'POST', body: keyRequestSchema, metadata: { noStore: true } },
        async (context) => {
          const paired = await this.pairing.redeem({
            endpoint: context,
            deviceCode: context.body.deviceCode,
            clientId: context.body.clientId,
          });
          context.setHeader('Cache-Control', 'no-store');
          context.setHeader('Pragma', 'no-cache');
          return context.json(paired);
        },
      ),
    };
  }
}

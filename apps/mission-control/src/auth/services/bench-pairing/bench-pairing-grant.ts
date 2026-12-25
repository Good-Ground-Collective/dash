import type { DBFieldAttribute } from 'better-auth';
import type { DeviceAuthorizationGrant } from 'better-auth/plugins/device-authorization';

import {
  benchDaemonClientId,
  deviceCodeRequestSchema,
} from '#src/auth/contracts/bench-pairing.ts';
import {
  BenchPairingClientRejectedError,
  BenchPairingSessionRedemptionError,
  BenchPairingUserBindingError,
} from '#src/auth/services/bench-pairing/bench-pairing-errors.ts';

/**
 * How the device-authorization plugin serves benches: only the Dash daemon may ask for a code, and
 * never for one already bound to a person. The code records which bench and permissions a person
 * approved and for which workspace, and it is never exchanged for a web session the way the plugin's own token endpoint
 * would.
 */
export class DaemonBenchPairingGrant implements DeviceAuthorizationGrant {
  readonly requestSchemaFields = {};
  readonly deviceCodeSchemaFields = {
    benchId: { type: 'string', required: false },
    harnessUpdate: { type: 'boolean', required: false },
    tasks: { type: 'boolean', required: false },
    workspaceId: { type: 'string', required: false },
  } satisfies Record<string, DBFieldAttribute>;

  authorizeRequest(
    input: Parameters<DeviceAuthorizationGrant['authorizeRequest']>[0],
  ) {
    const request = deviceCodeRequestSchema.parse(input.request);
    if (request.clientId !== benchDaemonClientId) {
      throw new BenchPairingClientRejectedError();
    }
    if (request.userId !== undefined) {
      throw new BenchPairingUserBindingError();
    }
    return { clientId: benchDaemonClientId, deviceCodeFields: {} };
  }

  assertSessionRedemption(input: { deviceCode: { clientId?: unknown } }): void {
    if (input.deviceCode.clientId === benchDaemonClientId) {
      throw new BenchPairingSessionRedemptionError();
    }
  }

  getVerificationContext(): undefined {
    return undefined;
  }
}

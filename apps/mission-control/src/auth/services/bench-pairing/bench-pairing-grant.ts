import type { DBFieldAttribute } from 'better-auth';
import type { DeviceAuthorizationGrant } from 'better-auth/plugins/device-authorization';

import { benchDaemonClientId } from '#src/auth/contracts/bench-pairing.ts';
import {
  BenchPairingClientRejectedError,
  BenchPairingSessionRedemptionError,
} from '#src/auth/errors.ts';

/**
 * How the device-authorization plugin serves benches: only the Dash daemon may ask for a code, the
 * code records which bench and permissions a person approved, and it is never exchanged for a web
 * session the way the plugin's own token endpoint would.
 */
export class DaemonBenchPairingGrant implements DeviceAuthorizationGrant {
  readonly requestSchemaFields = {};
  readonly deviceCodeSchemaFields = {
    benchId: { type: 'string', required: false },
    harnessUpdate: { type: 'boolean', required: false },
  } satisfies Record<string, DBFieldAttribute>;

  authorizeRequest(input: { request: { client_id?: string | undefined } }) {
    if (input.request.client_id !== benchDaemonClientId) {
      throw new BenchPairingClientRejectedError();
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

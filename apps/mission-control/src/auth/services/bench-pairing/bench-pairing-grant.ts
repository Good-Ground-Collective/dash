import type { DBFieldAttribute } from 'better-auth';
import type { DeviceAuthorizationGrant } from 'better-auth/plugins/device-authorization';

import { benchDaemonClientId } from '#src/auth/contracts/bench-pairing.ts';
import {
  BenchPairingClientRejectedError,
  BenchPairingSessionRedemptionError,
  BenchPairingUserBindingError,
} from '#src/auth/services/bench-pairing/bench-pairing-errors.ts';

/**
 * How the device-authorization plugin serves benches: only the Dash daemon may ask for a code, and
 * never for one already bound to a person. The code records which bench and permissions a person approved, and it is never exchanged for a web
 * session the way the plugin's own token endpoint would.
 */
export class DaemonBenchPairingGrant implements DeviceAuthorizationGrant {
  readonly requestSchemaFields = {};
  readonly deviceCodeSchemaFields = {
    benchId: { type: 'string', required: false },
    harnessUpdate: { type: 'boolean', required: false },
  } satisfies Record<string, DBFieldAttribute>;

  authorizeRequest(input: {
    request: { client_id?: string | undefined; user_id?: string | undefined };
  }) {
    if (input.request.client_id !== benchDaemonClientId) {
      throw new BenchPairingClientRejectedError();
    }
    if (input.request.user_id !== undefined) {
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

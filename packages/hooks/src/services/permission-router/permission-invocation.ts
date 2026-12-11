import type { RelayConfig } from '#src/config/relay-config.js';
import type { HookHarness } from '#src/contracts/hook-harness.js';

/** One hook invocation a permission router looks at. `relayConfig` is `undefined` when the relay is not configured. */
export interface PermissionInvocation {
  command: string | undefined;
  harness: HookHarness;
  stdin: string;
  relayConfig: RelayConfig | undefined;
}

import type { HooksConfig } from '#src/config/hooks-config.js';
import { BenchService } from '#src/services/bench-service/bench-service.js';

/**
 * Whether this machine's hooks may send heartbeats themselves. On a bench with the daemon's service
 * installed the daemon is the only sender, because Mission Control keys a session by the key that
 * reports it; the relay then neither starts nor keeps sending, and heartbeats wait in the outbox
 * for the daemon, however long it is stopped. A daemon removed by hand no longer counts as
 * installed, so it never leaves heartbeats stranded.
 */
export class RelayPermission {
  static mayRelay(config: HooksConfig): boolean {
    return !BenchService.isInstalled(config);
  }
}

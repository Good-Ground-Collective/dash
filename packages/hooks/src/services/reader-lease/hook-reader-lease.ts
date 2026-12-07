import type { HooksConfig } from '#src/config/hooks-config.js';
import type { RelayConfig } from '#src/config/relay-config.js';
import { FileHookLog } from '#src/services/hook-log/hook-log.js';
import { BestEffortReaderLeaseRefresh } from '#src/services/reader-lease/reader-lease-refresh.js';
import { RelayLauncher } from '#src/services/relay-launcher/relay-launcher.js';

/** The relay's reader lease, as every hook event keeps it. */
export class HookReaderLease {
  /**
   * Keeps the relay's reader lease fresh for the idle period while the relay is configured and ready,
   * so a relay that exited idle, and starts again with the next hook, still counts as a reader. It
   * writes nothing while the relay is unconfigured, halted, or deferred to the bench daemon, which
   * keeps a lease of its own.
   */
  static async renew(props: {
    config: HooksConfig;
    relayConfig: RelayConfig | undefined;
  }): Promise<void> {
    const { config, relayConfig } = props;

    if (
      relayConfig === undefined ||
      RelayLauncher.readiness({ config, relayConfig }) !== 'ready'
    ) {
      return;
    }
    await BestEffortReaderLeaseRefresh.forRelay({
      config,
      relayConfig,
      log: new FileHookLog({ logPath: config.logPath }),
    }).renew(BestEffortReaderLeaseRefresh.IDLE_TTL_MS);
  }
}

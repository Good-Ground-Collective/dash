import { HooksConfig } from '#src/config/hooks-config.js';
import { TeeConfig } from '#src/config/tee-config.js';
import { TeeNotConfiguredError } from '#src/errors.js';
import { CachedApiBaseResolver } from '#src/services/api-base-resolver/api-base-resolver.js';
import { FileHookLog } from '#src/services/hook-log/hook-log.js';
import { LocalMetricsTee } from '#src/services/metrics-tee/metrics-tee.js';
import { RelayLock } from '#src/services/relay-lock/relay-lock.js';

/**
 * `dash-hooks tee`: receives Claude Code's OTLP metrics on localhost and forwards them to Dash and
 * the other upstreams in the `tee` section of `hooks.json`, until it has been idle for a while and
 * Dash has everything. Hooks start it in the background; it can also be run by hand. Problems go to
 * `tee.log` in the state directory. It exits 1 when it can't run: no configuration, or the port is taken.
 */
export class TeeCommand {
  static async main(): Promise<void> {
    const config = HooksConfig.fromEnvironment();
    const lock = new RelayLock({ pidPath: config.teePidPath });
    let held = false;

    try {
      const teeConfig = await TeeConfig.load();
      if (teeConfig === undefined) {
        throw new TeeNotConfiguredError();
      }

      held = await lock.acquire();
      if (!held) {
        return;
      }

      const tee = new LocalMetricsTee({
        config,
        teeConfig: teeConfig.withRelayConfig(
          await new CachedApiBaseResolver({ config }).resolveConfig(
            teeConfig.relayConfig,
          ),
        ),
      });
      await tee.start();
      await tee.idle();
      await tee.stop();
    } catch (cause) {
      new FileHookLog({ logPath: config.teeLogPath }).failure({
        event: 'tee',
        cause,
        now: new Date(),
      });
      process.exitCode = 1;
    } finally {
      if (held) {
        await lock.release();
      }
    }
  }
}

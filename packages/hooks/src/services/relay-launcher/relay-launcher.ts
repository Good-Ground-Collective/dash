import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';

import type { HooksConfig } from '#src/config/hooks-config.js';
import type { RelayConfig } from '#src/config/relay-config.js';
import { RelayHaltRecord } from '#src/services/relay-halt-record/relay-halt-record.js';
import { RelayLock } from '#src/services/relay-lock/relay-lock.js';
import { RelayPermission } from '#src/services/relay-permission/relay-permission.js';

/** What a hook did about the relay after writing its heartbeat; `deferred` means the bench daemon sends. */
export type RelayLaunch =
  'unconfigured' | 'halted' | 'deferred' | 'running' | 'started';

/**
 * Starts a detached relay from a hook when none is running, so nothing extra has to be installed.
 * Two hooks may both start one; the relay's own lock lets one run and the other exit at once.
 */
export class RelayLauncher {
  /** Whether a relay would run here: it needs a configuration, a key Mission Control hasn't refused and no bench daemon sending for it. */
  static readiness(props: {
    config: HooksConfig;
    relayConfig: RelayConfig | undefined;
  }): 'unconfigured' | 'halted' | 'deferred' | 'ready' {
    const { config, relayConfig } = props;

    if (relayConfig === undefined) {
      return 'unconfigured';
    }
    if (
      RelayHaltRecord.isHalted(config.relayHaltPath, relayConfig.fingerprint)
    ) {
      return 'halted';
    }
    if (!RelayPermission.mayRelay(config)) {
      return 'deferred';
    }
    return 'ready';
  }

  /** Whether something will carry the mailbox to Mission Control: the bench daemon wherever its service is installed, otherwise this package's relay once it is configured and its key hasn't been refused. */
  static canDeliver(props: {
    config: HooksConfig;
    relayConfig: RelayConfig | undefined;
  }): boolean {
    if (!RelayPermission.mayRelay(props.config)) {
      return true;
    }
    const readiness = RelayLauncher.readiness(props);
    return readiness !== 'unconfigured' && readiness !== 'halted';
  }

  /**
   * `executable` and `args` are how this process was started, such as `node --flags dash-hooks.js`;
   * the relay adds `relay` to them, so it runs the same build with the same Node options.
   */
  static startIfNeeded(props: {
    config: HooksConfig;
    relayConfig: RelayConfig | undefined;
    executable: string;
    args: readonly string[];
  }): RelayLaunch {
    const { config, relayConfig } = props;

    const readiness = RelayLauncher.readiness({ config, relayConfig });
    if (readiness !== 'ready') {
      return readiness;
    }
    if (new RelayLock({ pidPath: config.relayPidPath }).isHeld()) {
      return 'running';
    }

    mkdirSync(config.stateDirectory, { recursive: true });
    const relay = spawn(props.executable, [...props.args, 'relay'], {
      cwd: config.stateDirectory,
      detached: true,
      stdio: 'ignore',
    });
    relay.on('error', () => undefined);
    relay.unref();
    return 'started';
  }
}

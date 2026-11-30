import { spawn } from 'node:child_process';

import type { HooksConfig } from '#src/config/hooks-config.js';
import type { TeeConfig } from '#src/config/tee-config.js';
import { RelayLock } from '#src/services/relay-lock/relay-lock.js';

/** What a hook did about the tee after writing its heartbeat. */
export type MetricsTeeLaunch = 'unconfigured' | 'running' | 'started';

/**
 * Starts a detached tee from a hook when the configuration asks for one and none is running, the
 * way `RelayLauncher` starts the relay. Two hooks may both start one; the tee's own lock lets one
 * run and the other exit at once.
 */
export class MetricsTeeLauncher {
  /** `executable` and `args` are how this process was started; the tee adds `tee` to them. */
  static startIfNeeded(props: {
    config: HooksConfig;
    teeConfig: TeeConfig | undefined;
    executable: string;
    args: readonly string[];
  }): MetricsTeeLaunch {
    const { config, teeConfig } = props;

    if (teeConfig === undefined) {
      return 'unconfigured';
    }
    if (new RelayLock({ pidPath: config.teePidPath }).isHeld()) {
      return 'running';
    }

    const tee = spawn(props.executable, [...props.args, 'tee'], {
      cwd: config.stateDirectory,
      detached: true,
      stdio: 'ignore',
    });
    tee.on('error', () => undefined);
    tee.unref();
    return 'started';
  }
}

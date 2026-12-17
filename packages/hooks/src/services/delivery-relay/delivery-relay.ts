import { z } from 'zod';

import { HooksConfig } from '#src/config/hooks-config.js';
import { RelayConfig } from '#src/config/relay-config.js';
import type { HookLog } from '#src/services/hook-log/hook-log.js';
import { RelayLauncher } from '#src/services/relay-launcher/relay-launcher.js';

/** Why nothing on this machine is carrying a message to Dash, or `undefined` when something will. */
export type UndeliveredReason =
  | 'unconfigured'
  | 'invalid-configuration'
  | 'halted'
  | 'relay-not-started'
  | undefined;

const deliveryRelayPropsSchema = z.object({
  config: z.instanceof(HooksConfig),
  environment: z
    .record(z.string(), z.string().optional())
    .describe(
      "The environment the process was started with, which says where the relay's configuration is.",
    ),
  log: z.custom<HookLog>(),
  event: z.string().min(1).describe('The name a failure is logged under.'),
});

export type DeliveryRelayProps = z.input<typeof deliveryRelayPropsSchema>;

/**
 * Gets what an agent just wrote to its outbox on its way to Dash. The hook that usually starts the
 * relay runs before the agent's command or tool call does, so whoever writes the outbox starts it
 * afterwards.
 */
export class DeliveryRelay {
  private readonly config: HooksConfig;
  private readonly environment: NodeJS.ProcessEnv;
  private readonly log: HookLog;
  private readonly event: string;

  constructor(props: DeliveryRelayProps) {
    const valid = deliveryRelayPropsSchema.parse(props);

    this.config = valid.config;
    this.environment = valid.environment;
    this.log = valid.log;
    this.event = valid.event;
  }

  /**
   * Starts the relay when one has to run, and says why nothing will deliver when that is so. A
   * failure here is logged and never thrown, since what the caller wrote is already on disk.
   */
  async start(): Promise<UndeliveredReason> {
    const loaded = await this.loadRelayConfig();
    const props = { config: this.config, relayConfig: loaded.relayConfig };

    try {
      RelayLauncher.startIfNeeded({
        ...props,
        executable: process.execPath,
        args: [...process.execArgv, process.argv[1] ?? ''],
      });
    } catch (cause) {
      this.log.failure({ event: this.event, cause, now: new Date() });
      return 'relay-not-started';
    }
    if (RelayLauncher.canDeliver(props)) {
      return undefined;
    }
    if (loaded.invalid) {
      return 'invalid-configuration';
    }

    return RelayLauncher.readiness(props) === 'halted'
      ? 'halted'
      : 'unconfigured';
  }

  /** The relay's configuration, or none when it is missing or invalid; an invalid one is logged, as the hooks do. */
  private async loadRelayConfig(): Promise<{
    relayConfig: RelayConfig | undefined;
    invalid: boolean;
  }> {
    try {
      return {
        relayConfig: await RelayConfig.load(this.environment),
        invalid: false,
      };
    } catch (cause) {
      this.log.failure({ event: this.event, cause, now: new Date() });
      return { relayConfig: undefined, invalid: true };
    }
  }
}

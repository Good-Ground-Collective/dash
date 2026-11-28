import type { AgentHeartbeat } from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

import { HooksConfig } from '#src/config/hooks-config.js';
import { HookEventNames } from '#src/contracts/hook-event-names.js';
import type { HookHarness } from '#src/contracts/hook-harness.js';
import { hookInputSchema } from '#src/contracts/hook-input.js';
import { jsonLineSchema } from '#src/contracts/json-line.js';
import { HeartbeatMapper } from '#src/services/heartbeat-mapper/heartbeat-mapper.js';
import { FileHookLog, type HookLog } from '#src/services/hook-log/hook-log.js';
import { OutboxRetention } from '#src/services/outbox-retention/outbox-retention.js';
import {
  FileSessionLedger,
  type SessionLedger,
} from '#src/services/session-ledger/session-ledger.js';

const hookStdinSchema = jsonLineSchema.pipe(hookInputSchema);

const fileHeartbeatHookPropsSchema = z.object({
  config: z.instanceof(HooksConfig),
});

export type FileHeartbeatHookProps = z.input<
  typeof fileHeartbeatHookPropsSchema
>;

/** One hook invocation: a subcommand naming the event, the hook's stdin, and the time it ran. */
export interface HookInvocation {
  command: string | undefined;
  harness: HookHarness;
  stdin: string;
  now: Date;
}

/** Turns one harness hook invocation into at most one heartbeat in the outbox. */
export interface HeartbeatHook {
  /** Never rejects: any failure goes to the hook log, so the agent's turn carries on. */
  handle(invocation: HookInvocation): Promise<AgentHeartbeat | undefined>;
}

export class FileHeartbeatHook implements HeartbeatHook {
  private readonly config: HooksConfig;
  private readonly ledger: SessionLedger;
  private readonly log: HookLog;

  constructor(props: FileHeartbeatHookProps) {
    const { config } = fileHeartbeatHookPropsSchema.parse(props);

    this.config = config;
    this.ledger = new FileSessionLedger({ config });
    this.log = new FileHookLog({ logPath: config.logPath });
  }

  async handle(
    invocation: HookInvocation,
  ): Promise<AgentHeartbeat | undefined> {
    try {
      return await this.write(invocation);
    } catch (cause) {
      this.log.failure({
        event: invocation.command ?? '',
        cause,
        now: invocation.now,
      });
      return undefined;
    }
  }

  private async write(
    invocation: HookInvocation,
  ): Promise<AgentHeartbeat | undefined> {
    const event = HookEventNames.fromCommand(invocation.command);
    const input = hookStdinSchema.parse(invocation.stdin.trim());

    const plan = HeartbeatMapper.plan({
      event,
      harness: invocation.harness,
      input,
      machine: this.config.machine,
    });
    const heartbeat =
      plan === undefined
        ? undefined
        : await this.ledger.record(plan, invocation.now);

    if (event === 'SessionStart') {
      await this.pruneOutbox(invocation);
    }
    return heartbeat;
  }

  /** Runs after the heartbeat is written and logs its own failures, so housekeeping never costs a heartbeat. */
  private async pruneOutbox(invocation: HookInvocation): Promise<void> {
    try {
      await OutboxRetention.prune(this.config, invocation.now);
    } catch (cause) {
      this.log.failure({
        event: invocation.command ?? '',
        cause,
        now: invocation.now,
      });
    }
  }
}

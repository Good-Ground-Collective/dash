import { access } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';

import { z } from 'zod';

import { HooksConfig } from '#src/config/hooks-config.js';
import { hookInputSchema } from '#src/contracts/hook-input.js';
import { jsonLineSchema } from '#src/contracts/json-line.js';
import { HeartbeatMapper } from '#src/services/heartbeat-mapper/heartbeat-mapper.js';
import { FileHookLog } from '#src/services/hook-log/hook-log.js';
import { NotificationAbsorption } from '#src/services/permission-router/pending/notification-absorption.js';
import { PendingPermissions } from '#src/services/permission-router/pending/pending-permissions.js';
import type { PermissionFallback } from '#src/services/permission-router/undecided/permission-fallback.js';
import { PluginVersionReader } from '#src/services/plugin-version-reader/plugin-version-reader.js';
import type { ClosedQuestion } from '#src/services/question-closing/closed-question.js';
import { FileSessionLedger } from '#src/services/session-ledger/session-ledger.js';

const hookStdinSchema = jsonLineSchema.pipe(hookInputSchema);

const undecidedPermissionPropsSchema = z.object({
  config: z.instanceof(HooksConfig),
  pending: z.instanceof(PendingPermissions),
  absorption: z.instanceof(NotificationAbsorption),
  pollIntervalMs: z
    .int()
    .positive()
    .describe(
      'How often the wait for the withdrawal to leave the outbox looks, and checks that the hook is still wanted.',
    ),
  deliveryWaitMs: z
    .int()
    .nonnegative()
    .describe(
      'The longest the heartbeat waits for the withdrawal to be delivered before it is written anyway. It ends before the hook is killed.',
    ),
});

export type UndecidedPermissionProps = z.input<
  typeof undecidedPermissionPropsSchema
>;

/**
 * Reports a routed permission prompt that went back to the terminal without a decision, so Dash
 * still shows the session as needing the person: it writes one question heartbeat. Dash closes
 * the ask's Needs you item when the withdrawal arrives, and the relay sends heartbeats before
 * envelopes, so the heartbeat waits, for a bounded time, until the withdrawal has left the
 * outbox. A signal, or a tool that ran, ends it with nothing written. The ask's notification,
 * which the heartbeat stands in for, is absorbed meanwhile. Never throws.
 */
export class UndecidedPermission {
  private readonly config: HooksConfig;
  private readonly pending: PendingPermissions;
  private readonly absorption: NotificationAbsorption;
  private readonly pollIntervalMs: number;
  private readonly deliveryWaitMs: number;

  constructor(props: UndecidedPermissionProps) {
    const valid = undecidedPermissionPropsSchema.parse(props);

    this.config = valid.config;
    this.pending = valid.pending;
    this.absorption = valid.absorption;
    this.pollIntervalMs = valid.pollIntervalMs;
    this.deliveryWaitMs = valid.deliveryWaitMs;
  }

  async report(props: {
    stdin: string;
    ask: ClosedQuestion;
    agentId: string | undefined;
    withdrawal: string | undefined;
    interrupt: AbortSignal | undefined;
    fallback: PermissionFallback | undefined;
  }): Promise<void> {
    if (props.fallback === undefined) {
      return;
    }

    try {
      await this.write({ ...props, fallback: props.fallback });
    } catch (cause) {
      new FileHookLog({ logPath: this.config.logPath }).failure({
        event: 'permission-request',
        cause,
        now: new Date(),
      });
    }
  }

  private async write(props: {
    stdin: string;
    ask: ClosedQuestion;
    agentId: string | undefined;
    withdrawal: string | undefined;
    interrupt: AbortSignal | undefined;
    fallback: PermissionFallback;
  }): Promise<void> {
    const { ask } = props;
    if (!(await this.wanted(props))) {
      return;
    }

    await this.absorption.leaveCredit({ ...ask, agentId: props.agentId });
    props.fallback.startRelay();
    await this.untilDelivered(props);
    if (!(await this.wanted(props))) {
      await this.absorption.dropCredit(ask);
      return;
    }

    const input = hookStdinSchema.parse(props.stdin.trim());
    const plan = HeartbeatMapper.plan({
      event: 'Notification',
      harness: 'claude-code',
      input: {
        ...input,
        notificationType: 'permission_prompt',
        message: `Claude needs your permission to use ${input.toolName ?? 'a tool'}`,
      },
      machine: this.config.machine,
      taskId: this.config.taskId,
      plugin: PluginVersionReader.describe(this.config.pluginRoot),
    });
    if (plan !== undefined) {
      await new FileSessionLedger({ config: this.config }).record(
        plan,
        new Date(),
      );
    }
    props.fallback.startRelay();
  }

  /** Waits until the withdrawal has left the outbox, the hook is no longer wanted, or the time is up. */
  private async untilDelivered(props: {
    ask: ClosedQuestion;
    withdrawal: string | undefined;
    interrupt: AbortSignal | undefined;
  }): Promise<void> {
    const { withdrawal } = props;
    const until = Date.now() + this.deliveryWaitMs;

    while (
      withdrawal !== undefined &&
      Date.now() < until &&
      (await access(withdrawal).then(
        () => true,
        () => false,
      )) &&
      (await this.wanted(props))
    ) {
      await sleep(this.pollIntervalMs, undefined, {
        signal: props.interrupt,
      }).catch(() => undefined);
    }
  }

  /** The hook is still running its course: no signal ended it and the tool has not run. */
  private async wanted(props: {
    ask: ClosedQuestion;
    interrupt: AbortSignal | undefined;
  }): Promise<boolean> {
    return (
      props.interrupt?.aborted !== true &&
      !(await this.pending.hasRun(props.ask))
    );
  }
}

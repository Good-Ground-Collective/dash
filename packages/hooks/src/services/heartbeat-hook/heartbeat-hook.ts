import { homedir } from 'node:os';

import type { AgentHeartbeat } from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

import { HooksConfig } from '#src/config/hooks-config.js';
import { HookEventNames } from '#src/contracts/hook-event-names.js';
import type { HookEvent } from '#src/contracts/hook-event.js';
import type { HookHarness } from '#src/contracts/hook-harness.js';
import { type HookInput, hookInputSchema } from '#src/contracts/hook-input.js';
import { jsonLineSchema } from '#src/contracts/json-line.js';
import { HeartbeatMapper } from '#src/services/heartbeat-mapper/heartbeat-mapper.js';
import type { HeartbeatPlan } from '#src/services/heartbeat-mapper/heartbeat-plan.js';
import { MissionRepositoryResolver } from '#src/services/heartbeat-hook/mission-repository-resolver.js';
import { FileHookLog, type HookLog } from '#src/services/hook-log/hook-log.js';
import {
  MissionCommand,
  type MissionCommandAction,
} from '#src/services/mission-scope/mission-command.js';
import {
  FileMissionScopeStore,
  type MissionScopeStore,
} from '#src/services/mission-scope/mission-scope-store.js';
import { NotificationAbsorption } from '#src/services/permission-router/pending/notification-absorption.js';
import { OutboxRetention } from '#src/services/outbox-retention/outbox-retention.js';
import { PluginVersionReader } from '#src/services/plugin-version-reader/plugin-version-reader.js';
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
  private readonly missions: MissionScopeStore;
  private readonly log: HookLog;
  private readonly repositoryResolver: MissionRepositoryResolver;
  private readonly absorption: NotificationAbsorption;

  constructor(props: FileHeartbeatHookProps) {
    const { config } = fileHeartbeatHookPropsSchema.parse(props);

    this.config = config;
    this.ledger = new FileSessionLedger({ config });
    this.missions = new FileMissionScopeStore({ config });
    this.log = new FileHookLog({ logPath: config.logPath });
    this.repositoryResolver = new MissionRepositoryResolver({
      config,
      dashRecords: this.missions,
      log: this.log,
    });
    this.absorption = new NotificationAbsorption({ config });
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
      taskId: this.config.taskId,
      plugin: PluginVersionReader.describe(this.config.pluginRoot),
    });
    if (event === 'PermissionRequest' && invocation.harness === 'claude-code') {
      await this.clearCredits(input.sessionId);
    }
    const heartbeat =
      plan === undefined || (await this.yieldsToRoutedAsk(plan, input))
        ? undefined
        : await this.ledger.record(plan, invocation.now);

    await this.followMission({ event, input, invocation });

    if (event === 'SessionStart') {
      await this.pruneOutbox(invocation);
    }
    return heartbeat;
  }

  /**
   * Whether the plan stands down for a permission ask routed to Dash from this session, which
   * absorbs the notification. In a task session (`DASH_TASK_ID` set) every such ask is routed
   * by the task runtime, so the plan yields without reading anything. Otherwise it reads the
   * pending files, and only for a plan that can yield, so other events cost nothing. When they
   * can't be read the heartbeat is written: a missed prompt is worse than a second push.
   */
  private async yieldsToRoutedAsk(
    plan: HeartbeatPlan,
    input: HookInput,
  ): Promise<boolean> {
    if (plan.yieldsToRoutedAsk !== true) {
      return false;
    }
    if (this.config.taskId !== undefined) {
      return true;
    }

    try {
      return await this.absorption.absorbs({
        sessionId: input.sessionId,
        agentId: input.agentId,
      });
    } catch {
      return false;
    }
  }

  /** A new permission request means the last prompt's notification, if it was still to come, no longer is. Never fails the hook. */
  private async clearCredits(sessionId: string): Promise<void> {
    try {
      await this.absorption.clearCredits(sessionId);
    } catch {
      return;
    }
  }

  /**
   * Keeps the session's mission scope in step with the `flight-rules mission` commands it runs: a
   * start records it, a stop or the session's end clears it. A subagent's commands and failed
   * commands are not the session's mission, and a session that reports no directory has nowhere to run status in.
   * Logs its own failures, so mission bookkeeping never costs a heartbeat.
   */
  private async followMission(props: {
    event: HookEvent;
    input: HookInput;
    invocation: HookInvocation;
  }): Promise<void> {
    try {
      await this.updateMissionScope(props);
    } catch (cause) {
      this.log.failure({
        event: props.invocation.command ?? '',
        cause,
        now: props.invocation.now,
      });
    }
  }

  private async updateMissionScope(props: {
    event: HookEvent;
    input: HookInput;
    invocation: HookInvocation;
  }): Promise<void> {
    const { event, input, invocation } = props;

    if (event === 'SessionEnd') {
      await this.missions.clear(input.sessionId);
      return;
    }
    if (
      event !== 'PostToolUse' ||
      input.toolName !== 'Bash' ||
      input.agentId !== undefined ||
      input.toolFailed
    ) {
      return;
    }

    const action = MissionCommand.parse(input.toolCommand, {
      cwd: input.cwd ?? '',
      home: homedir(),
    });
    if (action?.verb === 'stop') {
      await this.missions.clear(input.sessionId);
    } else if (action?.verb === 'start' && input.cwd) {
      await this.startMission({ input, invocation, action });
    }
  }

  /** Under the session's lifecycle lock, so a start that lost the race with `SessionEnd` writes nothing. */
  private async startMission(props: {
    input: HookInput;
    invocation: HookInvocation;
    action: Extract<MissionCommandAction, { verb: 'start' }>;
  }): Promise<void> {
    const { input, invocation, action } = props;

    await this.ledger.underLock(input.sessionId, async ({ ended }) => {
      if (ended) {
        return;
      }
      await this.missions.record({
        sessionId: input.sessionId,
        harness: invocation.harness,
        kind: action.kind,
        id: action.id,
        cwd: action.directory,
        repository: await this.repositoryResolver.of({
          sessionId: input.sessionId,
          harness: invocation.harness,
          action,
        }),
        startedAt: invocation.now.toISOString(),
      });
    });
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

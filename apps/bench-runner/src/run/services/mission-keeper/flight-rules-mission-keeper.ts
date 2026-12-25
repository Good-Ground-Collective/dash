import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk/core';
import { z } from 'zod';

import { startMissionSchema } from '#src/protocol/contracts/mission/start-mission.schema.ts';
import type { JsonLineParser } from '#src/protocol/services/json-line-parser/json-line-parser.ts';
import { ZodJsonLineParser } from '#src/protocol/services/json-line-parser/zod-json-line-parser.ts';
import type { LineWriter } from '#src/protocol/services/line-writer/line-writer.ts';
import type { ChatInputQueue } from '#src/run/services/chat-input-queue/chat-input-queue.ts';
import type { CommandRunner } from '#src/run/services/command-runner/command-runner.ts';
import { ContinuationBackoff } from '#src/run/services/mission-keeper/continuation-backoff.ts';
import type {
  MissionDecision,
  MissionKeeper,
  MissionStopEnd,
} from '#src/run/services/mission-keeper/mission-keeper.ts';
import { missionStatusSchema } from '#src/run/services/mission-keeper/mission-status.schema.ts';
import type { MissionStatus } from '#src/run/services/mission-keeper/mission-status.schema.ts';
import type { TaskPrompt } from '#src/run/services/task-prompt/task-prompt.ts';

const flightRulesMissionKeeperPropsSchema = z.object({
  mission: startMissionSchema,
  cwd: z.string().min(1).describe('The task folder flight-rules runs in.'),
  commands: z.custom<CommandRunner>().describe('Runs flight-rules.'),
  queue: z
    .custom<ChatInputQueue>()
    .describe('Where the continuation prompt goes.'),
  prompts: z
    .custom<Pick<TaskPrompt, 'continueMission' | 'stopMission'>>()
    .describe('Writes the continuation prompt and the stop message.'),
  writer: z
    .custom<Pick<LineWriter, 'diagnostic'>>()
    .describe('Where a failed status read is reported.'),
  statusTimeoutMs: z
    .number()
    .int()
    .positive()
    .describe('How long one status read may take.'),
  statusMaxBytes: z
    .number()
    .int()
    .positive()
    .describe('The most one status read may print.'),
  minDelayMs: z.number().int().positive().describe('The shortest back-off.'),
  maxDelayMs: z.number().int().positive().describe('The longest back-off.'),
  stopLimitMs: z
    .number()
    .int()
    .positive()
    .describe('How long a stopped mission has to leave before it is ended.'),
});

export class FlightRulesMissionKeeper implements MissionKeeper {
  private readonly props: z.output<typeof flightRulesMissionKeeperPropsSchema>;
  private readonly parser: JsonLineParser = new ZodJsonLineParser();
  private readonly backoff: ContinuationBackoff;
  private timer: NodeJS.Timeout | null = null;
  /** Grows with every turn and owner message, so a status read they overtook schedules nothing. */
  private revision = 0;
  private stopping = false;
  private stopSent = false;
  private stopDeadline: NodeJS.Timeout | null = null;
  private readonly stopEnd = Promise.withResolvers<MissionStopEnd>();
  private paused = false;
  private closed = false;
  private runSeen = false;
  private backgroundTasks = 0;

  constructor(props: z.input<typeof flightRulesMissionKeeperPropsSchema>) {
    this.props = flightRulesMissionKeeperPropsSchema.parse(props);
    this.backoff = new ContinuationBackoff({
      minDelayMs: this.props.minDelayMs,
      maxDelayMs: this.props.maxDelayMs,
    });
  }

  get stopped(): Promise<MissionStopEnd> {
    return this.stopEnd.promise;
  }

  async turnEnded(): Promise<MissionDecision> {
    this.cancel();
    this.revision += 1;
    const revision = this.revision;

    const status = await this.readStatus();
    if (this.closed) {
      return 'wait';
    }
    if (this.stopping) {
      return this.afterStop(status, revision);
    }
    if (status !== null && this.isOver(status)) {
      return 'end';
    }
    if (revision !== this.revision) {
      return 'wait';
    }

    this.backoff.record(status === null ? null : JSON.stringify(status.next));
    if (this.paused) {
      return 'wait';
    }
    this.schedule();
    return 'continue';
  }

  turnStarted(): void {
    this.cancel();
    this.revision += 1;
  }

  messageReceived(): void {
    this.turnStarted();
    this.backoff.reset();
  }

  observe(message: SDKMessage): void {
    if (
      message.type === 'system' &&
      message.subtype === 'background_tasks_changed'
    ) {
      this.backgroundTasks = message.tasks.filter(
        (task) => task.ambient !== true,
      ).length;
    }
  }

  pause(): void {
    if (this.stopping) {
      return;
    }
    this.paused = true;
    this.cancel();
  }

  resume(releasedHold = false): void {
    const held = this.paused || releasedHold;
    this.paused = false;
    if (!held || this.stopping || this.closed) {
      return;
    }
    this.backoff.reset();
    this.turnStarted();
    if (!this.props.queue.hasUnread()) {
      this.sendContinuation();
    }
  }

  stopRequested(): void {
    if (this.stopping) {
      return;
    }
    this.stopping = true;
    this.turnStarted();
  }

  stop(): void {
    if (this.stopSent || this.closed) {
      return;
    }
    this.stopRequested();
    this.stopSent = true;
    this.stopDeadline = setTimeout(() => {
      this.stopEnd.resolve('overdue');
    }, this.props.stopLimitMs);
    this.props.queue.push(
      { text: this.props.prompts.stopMission(), images: [], priority: 'next' },
      { kind: 'auto-continuation' },
    );
  }

  close(): void {
    this.closed = true;
    this.cancel();
    if (this.stopDeadline !== null) {
      clearTimeout(this.stopDeadline);
      this.stopDeadline = null;
    }
  }

  /**
   * flight-rules prints the status and then exits non-zero when it finds a dependency cycle, so
   * what it printed counts whatever the exit code.
   */
  private async readStatus(): Promise<MissionStatus | null> {
    const { commands, mission, cwd, writer } = this.props;
    const { statusTimeoutMs, statusMaxBytes } = this.props;
    try {
      const stdout = await commands.run(
        'flight-rules',
        ['mission', 'status', mission.scope, mission.id],
        statusTimeoutMs,
        { cwd, maxBufferBytes: statusMaxBytes, keepStdoutOnNonZeroExit: true },
      );
      const parsed = this.parser.parse(missionStatusSchema, stdout);
      if (parsed.success) {
        return parsed.data;
      }
      writer.diagnostic(`Mission status unreadable: ${parsed.reason}`);
    } catch (error) {
      writer.diagnostic(`Mission status failed: ${String(error)}`);
    }
    return null;
  }

  /**
   * A run that is gone ends the mission only once it was seen, since none exists before the first
   * turn starts it. A status that names no run at all says nothing either way.
   */
  private isOver(status: MissionStatus): boolean {
    const runGone = status.run === null && this.runSeen;
    this.runSeen ||= Boolean(status.run);
    return status.complete || runGone;
  }

  /**
   * A stopped mission ends once its run is gone, nothing runs in the background and the stop
   * message has been sent and read, since the run can be gone before it is sent. Until then the
   * status is looked at again, since a background task can leave without starting a turn.
   */
  private afterStop(
    status: MissionStatus | null,
    revision: number,
  ): MissionDecision {
    if (revision !== this.revision) {
      return 'wait';
    }
    const gone = status !== null && (status.complete || status.run === null);
    const told = this.stopSent && !this.props.queue.hasUnread();
    if (gone && told && this.backgroundTasks === 0) {
      return 'end';
    }
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.lookAgain();
    }, this.props.minDelayMs);
    return 'wait';
  }

  private async lookAgain(): Promise<void> {
    if ((await this.turnEnded()) === 'end') {
      this.stopEnd.resolve('exited');
    }
  }

  private schedule(): void {
    this.cancel();
    this.timer = setTimeout(() => {
      this.timer = null;
      this.prompt();
    }, this.backoff.delayMs);
  }

  /**
   * Pushes the continuation, or looks again after the same wait while a message or a background
   * task is still to wake the session: a task can leave without starting a turn.
   */
  private prompt(): void {
    if (this.props.queue.hasUnread() || this.backgroundTasks > 0) {
      this.schedule();
      return;
    }
    this.sendContinuation();
  }

  private sendContinuation(): void {
    const { queue, prompts, mission } = this.props;
    queue.push(
      { text: prompts.continueMission(mission), images: [] },
      { kind: 'auto-continuation' },
    );
  }

  private cancel(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }
}

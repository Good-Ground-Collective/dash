import type { SDKUserMessage } from '@anthropic-ai/claude-agent-sdk/core';
import { vi } from 'vitest';
import { z } from 'zod';

import { sampleMission } from '#src/protocol/__tests__/support/start-lines.ts';
import { AsyncChatInputQueue } from '#src/run/services/chat-input-queue/async-chat-input-queue.ts';
import { FlightRulesMissionKeeper } from '#src/run/services/mission-keeper/flight-rules-mission-keeper.ts';
import { ScriptedMissionStatus } from '#src/run/services/mission-keeper/__tests__/support/scripted-mission-status.ts';
import type { StatusReading } from '#src/run/services/mission-keeper/__tests__/support/scripted-mission-status.ts';
import type { MissionStopEnd } from '#src/run/services/mission-keeper/mission-keeper.ts';
import { BenchTaskPrompt } from '#src/run/services/task-prompt/bench-task-prompt.ts';

const keeperHarnessPropsSchema = z.object({
  readings: z
    .array(z.custom<StatusReading>())
    .describe('What the scripted mission status reads, in order.'),
});

/** A mission keeper on a real input queue, with a scripted status and the faked clock. */
export class KeeperHarness {
  readonly commands: ScriptedMissionStatus;
  readonly queue = new AsyncChatInputQueue();
  readonly diagnostics: string[] = [];
  readonly keeper: FlightRulesMissionKeeper;
  private readonly sent = this.queue.messages();

  constructor(props: z.input<typeof keeperHarnessPropsSchema>) {
    const { readings } = keeperHarnessPropsSchema.parse(props);
    this.commands = new ScriptedMissionStatus({ readings });
    this.keeper = new FlightRulesMissionKeeper({
      mission: sampleMission,
      cwd: '/work/task-1',
      commands: this.commands,
      queue: this.queue,
      prompts: new BenchTaskPrompt(),
      writer: {
        diagnostic: (text) => {
          this.diagnostics.push(text);
        },
      },
      statusTimeoutMs: 30_000,
      statusMaxBytes: 4 * 1024 * 1024,
      minDelayMs: 60_000,
      maxDelayMs: 15 * 60_000,
      stopLimitMs: 30 * 60_000,
    });
  }

  /** Reports the background tasks running, as the SDK does. */
  backgroundTasks(tasks: { ambient?: boolean }[]): void {
    this.keeper.observe({
      type: 'system',
      subtype: 'background_tasks_changed',
      tasks: tasks.map((task, index) => ({
        task_id: `task-${index}`,
        task_type: 'local_agent',
        description: 'A ticket',
        ...task,
      })),
      uuid: '00000000-0000-0000-0000-000000000000',
      session_id: 'session-1',
    });
  }

  /** Whether a continuation arrives exactly `minutes` from now, and reads it. */
  async continuesAfter(minutes: number): Promise<boolean> {
    await vi.advanceTimersByTimeAsync(minutes * 60_000 - 1);
    if (this.queue.hasUnread()) {
      return false;
    }
    await vi.advanceTimersByTimeAsync(1);
    return (await this.read()) !== null;
  }

  /** Reads the message that waits, or null when none does. */
  async read(): Promise<SDKUserMessage | null> {
    if (!this.queue.hasUnread()) {
      return null;
    }
    const next = await this.sent.next();
    return next.done === true ? null : next.value;
  }

  /** Ends the input and reads how many messages were still waiting. */
  async unread(): Promise<number> {
    this.queue.close();
    let count = 0;
    while ((await this.sent.next()).done === false) {
      count += 1;
    }
    return count;
  }

  /** Which way a stopped mission's session was told to close, or null while it was not. */
  async stopEnd(): Promise<MissionStopEnd | null> {
    return Promise.race([this.keeper.stopped, Promise.resolve(null)]);
  }

  /** Plays one turn: it starts, ends, and the keeper decides. */
  turn(): ReturnType<FlightRulesMissionKeeper['turnEnded']> {
    this.keeper.turnStarted();
    return this.keeper.turnEnded();
  }
}

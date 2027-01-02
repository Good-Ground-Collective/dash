import { vi } from 'vitest';
import { z } from 'zod';

import type { MessageSettings } from '#src/protocol/contracts/settings/message-settings.schema.ts';
import { SdkFixtures } from '#src/run/services/sdk-message-translator/__tests__/support/sdk-fixtures.ts';
import { ScriptedQuery } from '#src/run/services/task-run/__tests__/support/scripted-query.ts';
import type {
  ScriptStep,
  SettingsCall,
} from '#src/run/services/task-run/__tests__/support/scripted-query.ts';
import { TaskHarness } from '#src/run/services/task-run/__tests__/support/task-harness.ts';
import type { CommandRunner } from '#src/run/services/command-runner/command-runner.ts';

const fixtures = new SdkFixtures();

/** The first turn, which ends once released, then one follow-up. */
const twoTurns: ScriptStep[] = [
  { awaitMessage: true },
  { awaitRelease: true },
  { yield: fixtures.success({ result: 'one' }) },
  { awaitMessage: true },
  { yield: fixtures.success({ result: 'two' }) },
  { awaitInputEnd: true },
];

/** A first turn that ends once released, with every message read as soon as it is queued. */
export const readingAhead: ScriptStep[] = [
  { awaitMessage: true },
  { readAhead: true },
  { awaitRelease: true },
  { yield: fixtures.success({ result: 'one' }) },
  { awaitInputEnd: true },
];

const settingsChatPropsSchema = z.object({
  onSettings: z
    .custom<(call: SettingsCall) => Promise<void>>()
    .optional()
    .describe('How the session answers a change.'),
  commands: z
    .custom<CommandRunner>()
    .optional()
    .describe('What runs the commands of the run, in place of the usual one.'),
  steps: z
    .custom<ScriptStep[]>()
    .default(twoTurns)
    .describe('The script the session plays.'),
});

/** A chat run on a scripted session, under faked timers, that is sent messages with settings. */
export class SettingsChat {
  readonly query: ScriptedQuery;
  readonly harness: TaskHarness;
  /** The run's exit code, once one was started. */
  done: Promise<number> = Promise.resolve(0);
  private readonly checked = Promise.withResolvers<void>();

  constructor(props: z.input<typeof settingsChatPropsSchema> = {}) {
    const { onSettings, commands, steps } =
      settingsChatPropsSchema.parse(props);
    this.query = new ScriptedQuery({ steps, onSettings });
    const versionCheck = { assertSupported: () => this.checked.promise };
    this.harness = new TaskHarness(
      commands === undefined
        ? { query: this.query, versionCheck }
        : { query: this.query, versionCheck, commands },
    );
  }

  /** Runs the start line up to the point where its session would be started. */
  async startWithoutSession(line: string): Promise<void> {
    this.harness.send(line);
    this.done = this.harness.run();
    await this.settle();
  }

  /** Runs the start line with its session started and its first turn under way. */
  async start(line: string): Promise<void> {
    await this.startWithoutSession(line);
    await this.startSession();
  }

  async startSession(): Promise<void> {
    this.checked.resolve();
    await this.settle();
  }

  send(settings: MessageSettings, id = 'm-2'): void {
    this.harness.send(
      JSON.stringify({ type: 'message', id, text: id, settings }),
    );
  }

  /** Sends one message for each model, all at once, with the model's name as its id. */
  sendModels(models: string[]): void {
    for (const model of models) {
      this.send({ model }, model);
    }
  }

  /**
   * Lets the pending stdin lines and stream callbacks run. It ticks several times, since each
   * queued message gives up a real turn of the event loop, which one tick may not reach.
   */
  async settle(): Promise<void> {
    for (let tick = 0; tick < 10; tick += 1) {
      await vi.advanceTimersByTimeAsync(1);
    }
  }

  /** Ends the first turn and lets the follow-up run until the chat is over. */
  async finish(): Promise<void> {
    this.query.release();
    await vi.advanceTimersByTimeAsync(60_000);
    await this.done;
  }

  /** A session that never answers a change. */
  static unanswered(): Promise<void> {
    return new Promise<void>(() => undefined);
  }
}

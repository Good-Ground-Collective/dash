import { z } from 'zod';

import type {
  CommandRunner,
  CommandRunOptions,
} from '#src/run/services/command-runner/command-runner.ts';

const recordingMissionCommandsPropsSchema = z.object({
  failing: z
    .array(z.enum(['hold', 'unhold', 'stop']))
    .default([])
    .describe('The verbs whose command fails.'),
  run: z
    .object({ runId: z.string() })
    .nullable()
    .default({ runId: 'run-1' })
    .describe('The run a status read shows until the mission is stopped.'),
  held: z
    .boolean()
    .default(false)
    .describe('Whether the run is already held before any command.'),
  stopReturns: z
    .custom<Promise<void>>()
    .optional()
    .describe(
      'What the stop command waits for before it returns; the run is gone at once.',
    ),
});

/** A `CommandRunner` that stands in for `flight-rules mission` and keeps every call. */
export class RecordingMissionCommands implements CommandRunner {
  readonly calls: { args: readonly string[]; cwd: string | undefined }[] = [];
  private readonly props: z.output<typeof recordingMissionCommandsPropsSchema>;
  private stopped = false;
  private held: boolean;

  constructor(props: z.input<typeof recordingMissionCommandsPropsSchema> = {}) {
    this.props = recordingMissionCommandsPropsSchema.parse(props);
    this.held = this.props.held;
  }

  /** The calls other than status reads. */
  get controls(): (readonly string[])[] {
    return this.calls
      .map((call) => call.args)
      .filter((args) => args[1] !== 'status');
  }

  async run(
    command: string,
    args: readonly string[],
    _timeoutMs: number,
    options: CommandRunOptions = {},
  ): Promise<string> {
    this.calls.push({ args, cwd: options.cwd });
    const verb = args[1];
    if (verb === 'stop') {
      this.stopped = true;
      await this.props.stopReturns;
    }
    if (this.props.failing.some((failing) => failing === verb)) {
      throw new Error(`${command} ${verb} refused`);
    }
    if (verb === 'unhold') {
      const mission = this.held ? 'unheld' : 'not held';
      this.held = false;
      return JSON.stringify({ mission });
    }
    this.held ||= verb === 'hold';
    return JSON.stringify({
      complete: false,
      run: this.stopped ? null : this.props.run,
      next: [],
    });
  }
}

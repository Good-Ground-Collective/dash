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
});

/** A `CommandRunner` that stands in for `flight-rules mission` and keeps every call. */
export class RecordingMissionCommands implements CommandRunner {
  readonly calls: { args: readonly string[]; cwd: string | undefined }[] = [];
  private readonly props: z.output<typeof recordingMissionCommandsPropsSchema>;
  private stopped = false;

  constructor(props: z.input<typeof recordingMissionCommandsPropsSchema> = {}) {
    this.props = recordingMissionCommandsPropsSchema.parse(props);
  }

  /** The calls other than status reads. */
  get controls(): (readonly string[])[] {
    return this.calls
      .map((call) => call.args)
      .filter((args) => args[1] !== 'status');
  }

  run(
    command: string,
    args: readonly string[],
    _timeoutMs: number,
    options: CommandRunOptions = {},
  ): Promise<string> {
    this.calls.push({ args, cwd: options.cwd });
    const verb = args[1];
    if (this.props.failing.some((failing) => failing === verb)) {
      return Promise.reject(new Error(`${command} ${verb} refused`));
    }
    this.stopped ||= verb === 'stop';
    return Promise.resolve(
      JSON.stringify({
        complete: false,
        run: this.stopped ? null : this.props.run,
        next: [],
      }),
    );
  }
}

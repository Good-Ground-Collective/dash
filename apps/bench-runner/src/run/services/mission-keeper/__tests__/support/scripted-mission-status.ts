import { z } from 'zod';

import type {
  CommandRunner,
  CommandRunOptions,
} from '#src/run/services/command-runner/command-runner.ts';

const statusReadingSchema = z.object({
  complete: z.boolean().default(false),
  run: z
    .union([
      z.object({ runId: z.string() }).nullable(),
      z.literal('omitted').transform(() => undefined),
    ])
    .prefault(null),
  next: z.array(z.string()).default([]),
});

const printedReadingSchema = z.union([
  z.string(),
  statusReadingSchema.transform((reading) => JSON.stringify(reading)),
]);

const cleanExitSchema = printedReadingSchema.transform((printed) => ({
  exitCode: 0,
  printed,
}));

const nonZeroExitSchema = z.object({
  exitCode: z.number().int().positive(),
  printed: printedReadingSchema,
});

const scriptedMissionStatusPropsSchema = z.object({
  readings: z
    .array(z.union([z.instanceof(Error), nonZeroExitSchema, cleanExitSchema]))
    .min(1)
    .describe(
      'What each read prints, how it exits non-zero, or the error it fails with; the last repeats.',
    ),
});

export type StatusReading = z.input<
  typeof scriptedMissionStatusPropsSchema
>['readings'][number];

/** A `CommandRunner` that stands in for `flight-rules mission status`. */
export class ScriptedMissionStatus implements CommandRunner {
  readonly calls: {
    command: string;
    args: readonly string[];
    timeoutMs: number;
    cwd: string | undefined;
  }[] = [];
  private readonly readings: z.output<
    typeof scriptedMissionStatusPropsSchema
  >['readings'];

  constructor(props: z.input<typeof scriptedMissionStatusPropsSchema>) {
    this.readings = scriptedMissionStatusPropsSchema.parse(props).readings;
  }

  run(
    command: string,
    args: readonly string[],
    timeoutMs: number,
    options: CommandRunOptions = {},
  ): Promise<string> {
    this.calls.push({ command, args, timeoutMs, cwd: options.cwd });
    const reading =
      this.readings.length > 1 ? this.readings.shift() : this.readings[0];
    if (reading instanceof Error) {
      return Promise.reject(reading);
    }
    const exitCode = reading?.exitCode ?? 0;
    if (exitCode !== 0 && options.keepStdoutOnNonZeroExit !== true) {
      return Promise.reject(new Error(`Command failed: exit ${exitCode}`));
    }
    return Promise.resolve(reading?.printed ?? '');
  }
}

import { parseArgs } from 'node:util';

import { z } from 'zod';

import { hookHarnessSchema } from '#src/contracts/hook-harness.js';

/** The command line of a hook: the event subcommand and the harness that sent it. An unknown harness fails the parse. */
export const hookArgumentsSchema = z
  .object({
    positionals: z.array(z.string()),
    values: z.object({
      harness: hookHarnessSchema.default('claude-code'),
    }),
  })
  .transform(({ positionals, values }) => ({
    command: positionals[0],
    harness: values.harness,
  }));

export type HookArguments = z.output<typeof hookArgumentsSchema>;

/** Splits `dash-hooks <event> [--harness <name>]` into its parts. */
export class HookArgumentParser {
  static parse(args: readonly string[]): HookArguments {
    return hookArgumentsSchema.parse(HookArgumentParser.split(args));
  }

  /** The event subcommand alone, found the same way as in `parse` but without checking the harness, so a failure can still name its event. */
  static command(args: readonly string[]): string | undefined {
    return HookArgumentParser.split(args).positionals[0];
  }

  private static split(args: readonly string[]) {
    return parseArgs({
      args: [...args],
      allowPositionals: true,
      strict: false,
      options: { harness: { type: 'string' } },
    });
  }
}

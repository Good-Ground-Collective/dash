import type { Options } from '@anthropic-ai/claude-agent-sdk/core';
import { z } from 'zod';

import type { StartLine } from '#src/protocol/contracts/start-line.schema.ts';
import type { LineWriter } from '#src/protocol/services/line-writer/line-writer.ts';
import { RestrictionNotAppliedError } from '#src/run/errors.ts';
import type { RestrictionConfirmation } from '#src/run/services/restriction-confirmation/restriction-confirmation.ts';

const lineRestrictionConfirmationPropsSchema = z.object({
  writer: z
    .custom<Pick<LineWriter, 'write'>>()
    .describe('Where the confirmation goes.'),
});

const restrictedOptionsSchema = z.object({
  strictMcpConfig: z.literal(true),
  settings: z.object({ enabledPlugins: z.record(z.string(), z.unknown()) }),
  mcpServers: z.record(z.string(), z.unknown()),
});

export class LineRestrictionConfirmation implements RestrictionConfirmation {
  private readonly props: z.output<
    typeof lineRestrictionConfirmationPropsSchema
  >;

  constructor(props: z.input<typeof lineRestrictionConfirmationPropsSchema>) {
    this.props = lineRestrictionConfirmationPropsSchema.parse(props);
  }

  assertApplied(start: StartLine, options: Options): void {
    if (start.restriction !== undefined) {
      this.restricted(options);
    }
  }

  confirm(start: StartLine, options: Options): void {
    if (start.restriction === undefined) {
      return;
    }

    const { disabledPlugins, mcpServers } = this.restricted(options);
    this.props.writer.write({
      type: 'restriction.applied',
      disabledPlugins,
      mcpServers,
    });
  }

  /** What the options keep the run from, in the daemon's terms. */
  private restricted(options: Options) {
    const restricted = restrictedOptionsSchema.safeParse(options);
    if (!restricted.success) {
      throw new RestrictionNotAppliedError();
    }

    const { settings, mcpServers } = restricted.data;
    return {
      disabledPlugins: Object.entries(settings.enabledPlugins)
        .filter(([, enabled]) => enabled === false)
        .map(([id]) => id),
      mcpServers: Object.keys(mcpServers),
    };
  }
}

import { z } from 'zod';

import type { AgentAuthentication } from '#src/auth/exposures/api-key-authentication/api-key-authentication.ts';
import {
  benchCommandBatchSchema,
  benchCommandRecordSchema,
  benchCommandResultMessageSchema,
} from '#src/benches/contracts/bench-command.ts';
import { benchReportParamsSchema } from '#src/benches/contracts/bench-report.ts';
import type { BenchCommands } from '#src/benches/services/bench-commands/bench-commands.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';

const benchCommandsRoutesPropsSchema = z.object({
  authentication: z.custom<AgentAuthentication>(),
  commands: z.custom<BenchCommands>(),
});

/**
 * `GET /api/benches/:benchId/commands`, the harness updates the bench was asked for, and
 * `POST /api/benches/:benchId/commands/results`, how each went, for the key of bench `:benchId`
 * with `bench:harness-update`. A key without that scope, another bench's key and any agent key
 * are refused with 403, so a bench that was not paired for updates learns of none. Each command
 * names a harness by its id and carries nothing else.
 */
export class BenchCommandsRoutes {
  private readonly authentication: AgentAuthentication;
  private readonly commands: BenchCommands;

  constructor(props: z.input<typeof benchCommandsRoutesPropsSchema>) {
    const parsed = benchCommandsRoutesPropsSchema.parse(props);
    this.authentication = parsed.authentication;
    this.commands = parsed.commands;
  }

  register(app: ZodFastifyInstance): void {
    app.get(
      '/api/benches/:benchId/commands',
      {
        onRequest: this.authentication.require('bench:harness-update'),
        schema: {
          params: benchReportParamsSchema,
          response: { 200: benchCommandBatchSchema },
        },
      },
      async (request) => ({
        commands: await this.commands.pending({
          caller: this.authentication.caller(request),
          benchId: request.params.benchId,
        }),
      }),
    );

    app.post(
      '/api/benches/:benchId/commands/results',
      {
        config: RouteWrites.machine(
          'A bench daemon reports command results with a bench:harness-update API key.',
        ),
        onRequest: this.authentication.require('bench:harness-update'),
        schema: {
          params: benchReportParamsSchema,
          body: benchCommandResultMessageSchema,
          response: { 200: benchCommandRecordSchema },
        },
      },
      async (request) =>
        this.commands.recordResult({
          caller: this.authentication.caller(request),
          benchId: request.params.benchId,
          message: request.body,
        }),
    );
  }
}

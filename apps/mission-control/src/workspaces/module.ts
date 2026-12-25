import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import type { HttpModule } from '#src/platform/contracts/http-module.ts';
import type { Database } from '#src/platform/services/database/database.ts';
import {
  DrizzleWorkspaceRepository,
  type WorkspaceRepository,
} from '#src/workspaces/repositories/workspaces/workspace-repository.ts';

const workspacesModulePropsSchema = z.object({
  workspaces: z.custom<WorkspaceRepository>(),
});

/** The workspaces people work in, and who is in each. It serves no routes. */
export class WorkspacesModule implements HttpModule {
  readonly workspaces: WorkspaceRepository;
  readonly plugin: FastifyPluginAsyncZod;

  constructor(input: z.input<typeof workspacesModulePropsSchema>) {
    this.workspaces = workspacesModulePropsSchema.parse(input).workspaces;
    this.plugin = async () => {};
  }

  /** Wires the module from what the composition root already holds. Workspaces are stored in `database`. */
  static on(props: { database: Database }): WorkspacesModule {
    return new WorkspacesModule({
      workspaces: new DrizzleWorkspaceRepository(props),
    });
  }
}

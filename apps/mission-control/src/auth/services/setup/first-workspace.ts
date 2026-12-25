import type {
  BetterAuthPluginDBSchema,
  DBTransactionAdapter,
} from 'better-auth';

import { workspaceRoleSchema } from '#src/workspaces/definitions/workspace-roles/workspace-roles.ts';

export interface FirstWorkspace {
  /** The Better Auth models `create` writes, for a plugin to declare. */
  readonly schema: BetterAuthPluginDBSchema;
  /** Writes the workspace and its owner through `adapter`, so both join its transaction. */
  create(props: {
    adapter: DBTransactionAdapter;
    name: string;
    ownerUserId: string;
  }): Promise<void>;
}

/**
 * The first person's workspace, written through Better Auth's adapter so it commits with them or not at all.
 * `WorkspaceRepository.create` writes the same rows outside setup, so the two must change together.
 */
export class AdapterFirstWorkspace implements FirstWorkspace {
  readonly schema: BetterAuthPluginDBSchema = {
    workspace: {
      fields: {
        name: { type: 'string', required: true },
        createdAt: { type: 'date', required: true },
        updatedAt: { type: 'date', required: true },
      },
    },
    workspaceMember: {
      fields: {
        workspaceId: { type: 'string', required: true },
        userId: { type: 'string', required: true },
        role: { type: 'string', required: true },
        lastUsedAt: { type: 'date', required: false },
        createdAt: { type: 'date', required: true },
      },
    },
  };

  async create(props: {
    adapter: DBTransactionAdapter;
    name: string;
    ownerUserId: string;
  }): Promise<void> {
    const createdAt = new Date();
    const workspace = await props.adapter.create<
      { name: string; createdAt: Date; updatedAt: Date },
      { id: string }
    >({
      model: 'workspace',
      data: { name: props.name, createdAt, updatedAt: createdAt },
    });

    await props.adapter.create({
      model: 'workspaceMember',
      data: {
        workspaceId: workspace.id,
        userId: props.ownerUserId,
        role: workspaceRoleSchema.enum.owner,
        createdAt,
      },
    });
  }
}

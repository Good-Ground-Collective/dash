import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { z } from 'zod';

import type { ServicePrincipal } from '#src/auth/contracts/principal.ts';
import { taskBenchOwners } from '#src/tasks/__tests__/support/task-fixtures.ts';

const taskBenchPrincipalsPropsSchema = z.object({
  unpaired: z.custom<ReadonlySet<string>>().default(() => new Set<string>()),
});

/** The bench accounts of the task tests, as the service account repository lists them for their owner. */
export class TaskBenchPrincipals {
  /** The bench ids `find` was asked for, in order. */
  readonly lookups: string[] = [];
  private readonly unpaired: ReadonlySet<string>;

  constructor(props: z.input<typeof taskBenchPrincipalsPropsSchema> = {}) {
    this.unpaired = taskBenchPrincipalsPropsSchema.parse(props).unpaired;
  }

  async find(props: { id: string }): Promise<ServicePrincipal | null> {
    this.lookups.push(props.id);
    const ownerUserId = taskBenchOwners.get(props.id);
    if (ownerUserId === undefined) {
      return null;
    }
    const owned = await this.listOwnedBy({ ownerUserId });
    return owned.find((principal) => principal.id === props.id) ?? null;
  }

  async listOwnedBy(props: {
    ownerUserId: string;
  }): Promise<ServicePrincipal[]> {
    return [...taskBenchOwners]
      .filter(([, ownerUserId]) => ownerUserId === props.ownerUserId)
      .map(([id, ownerUserId]) => ({
        id,
        email: `svc-${id}@service.invalid`,
        name: `bench-${id.slice(-2)}`,
        ownerUserId,
        workspaceId: foundingWorkspaceId,
        benchId: `bench-${id.slice(-2)}`,
        agentName: null,
        description: 'A bench',
        hue: 'neutral',
        scopes: this.unpaired.has(id)
          ? ['heartbeat:write']
          : ['heartbeat:write', 'bench:tasks'],
        createdAt: '2026-03-01T09:00:00.000Z',
      }));
  }
}

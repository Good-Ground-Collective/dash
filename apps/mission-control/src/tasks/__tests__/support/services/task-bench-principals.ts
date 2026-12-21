import type { ServicePrincipal } from '#src/auth/contracts/principal.ts';
import { taskBenchOwners } from '#src/tasks/__tests__/support/task-fixtures.ts';

/** The bench accounts of the task tests, as the service account repository lists them for their owner. */
export class TaskBenchPrincipals {
  private readonly unpaired: ReadonlySet<string>;

  constructor(unpaired: ReadonlySet<string> = new Set()) {
    this.unpaired = unpaired;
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

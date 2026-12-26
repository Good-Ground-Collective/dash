import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { z } from 'zod';

import type { ServicePrincipal } from '#src/auth/contracts/principal.ts';
import { taskBenchOwners } from '#src/tasks/__tests__/support/task-fixtures.ts';

const taskBenchPrincipalsPropsSchema = z.object({
  unpaired: z.custom<ReadonlySet<string>>().default(() => new Set<string>()),
  elsewhere: z.custom<ReadonlySet<string>>().default(() => new Set<string>()),
  personal: z.custom<ReadonlySet<string>>().default(() => new Set<string>()),
});

/** The bench accounts of the task tests, as the service account repository lists them: all in the founding workspace but those named `elsewhere`, which it does not list there. */
export class TaskBenchPrincipals {
  /** The bench ids `find` was asked for, in order. */
  readonly lookups: string[] = [];
  private readonly unpaired: ReadonlySet<string>;
  private readonly elsewhere: ReadonlySet<string>;
  private readonly personal: ReadonlySet<string>;

  constructor(props: z.input<typeof taskBenchPrincipalsPropsSchema> = {}) {
    const parsed = taskBenchPrincipalsPropsSchema.parse(props);
    this.unpaired = parsed.unpaired;
    this.elsewhere = parsed.elsewhere;
    this.personal = parsed.personal;
  }

  async find(props: { id: string }): Promise<ServicePrincipal | null> {
    this.lookups.push(props.id);
    const listed = await this.listInWorkspace({
      workspaceId: foundingWorkspaceId,
    });
    return listed.find((principal) => principal.id === props.id) ?? null;
  }

  async listInWorkspace(props: {
    workspaceId: string;
  }): Promise<ServicePrincipal[]> {
    const shared = props.workspaceId === foundingWorkspaceId;
    const listed = [...(shared ? taskBenchOwners : [])].filter(
      ([id]) => !this.elsewhere.has(id),
    );
    return listed.map(([id, ownerUserId]) => ({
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
      personal: this.personal.has(id),
      createdAt: '2026-03-01T09:00:00.000Z',
    }));
  }
}

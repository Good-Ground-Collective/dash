import { z } from 'zod';

import type { SessionStarters } from '#src/questions/repositories/session-starters/session-starters.ts';
import type { Task } from '#src/tasks/contracts/task.ts';

const inMemorySessionStartersPropsSchema = z.object({
  stored: z
    .custom<Map<string, Task>>((value) => value instanceof Map)
    .optional(),
});

/** Session starters over tasks held in memory, with the same rules as the Postgres repository. With no `stored`, no session has one. */
export class InMemorySessionStarters implements SessionStarters {
  private readonly stored: Map<string, Task>;

  constructor(props: z.input<typeof inMemorySessionStartersPropsSchema> = {}) {
    const parsed = inMemorySessionStartersPropsSchema.parse(props);
    this.stored = parsed.stored ?? new Map();
  }

  async starterOf(props: {
    principalId: string;
    sessionId: string;
    workspaceId: string;
  }): Promise<string | null> {
    const [only, another] = new Set(
      [...this.stored.values()]
        .filter(
          (task) =>
            task.benchId === props.principalId &&
            task.sessionId === props.sessionId &&
            task.workspaceId === props.workspaceId,
        )
        .map((task) => task.ownerUserId),
    );
    return another === undefined ? (only ?? null) : null;
  }
}

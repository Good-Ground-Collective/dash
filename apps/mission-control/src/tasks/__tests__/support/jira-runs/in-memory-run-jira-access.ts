import { z } from 'zod';

import type { Task } from '#src/tasks/contracts/task.ts';
import { RunClaims } from '#src/tasks/definitions/run-claims/run-claims.ts';
import type {
  RunJiraAccessRecord,
  RunJiraAccessRepository,
} from '#src/tasks/repositories/run-jira-access/run-jira-access-repository.ts';

const inMemoryRunJiraAccessPropsSchema = z.object({
  stored: z.custom<Map<string, Task>>((value) => value instanceof Map),
});

export class InMemoryRunJiraAccess implements RunJiraAccessRepository {
  private readonly stored: Map<string, Task>;

  constructor(props: z.input<typeof inMemoryRunJiraAccessPropsSchema>) {
    this.stored = inMemoryRunJiraAccessPropsSchema.parse(props).stored;
  }

  async record(props: RunJiraAccessRecord): Promise<void> {
    const found = this.stored.get(props.taskId);
    const own =
      found?.workspaceId === props.workspaceId &&
      found.benchId === props.benchId
        ? found
        : undefined;
    RunClaims.live({ ...props, task: own });
    if (own !== undefined) {
      own.jiraAccess = props.access;
    }
  }
}

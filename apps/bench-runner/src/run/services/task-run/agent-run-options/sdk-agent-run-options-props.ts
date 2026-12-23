import { z } from 'zod';

import type { TaskPermissions } from '#src/run/services/task-permissions/task-permissions.ts';
import type { TaskPrompt } from '#src/run/services/task-prompt/task-prompt.ts';

export const sdkAgentRunOptionsPropsSchema = z.object({
  taskPrompt: z.custom<TaskPrompt>().describe('Writes the instructions.'),
  permissions: z
    .custom<TaskPermissions>()
    .describe('Decides each tool call that needs permission.'),
});

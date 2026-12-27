import { z } from 'zod';

import type { DashToolApproval } from '#src/run/services/dash-tool-approval/dash-tool-approval.ts';
import { PassedServerDashToolApproval } from '#src/run/services/dash-tool-approval/passed-server-dash-tool-approval.ts';
import type { StepMessages } from '#src/run/services/step-messages/step-messages.ts';
import type { TaskPermissions } from '#src/run/services/task-permissions/task-permissions.ts';
import type { TaskPrompt } from '#src/run/services/task-prompt/task-prompt.ts';

export const sdkAgentRunOptionsPropsSchema = z.object({
  taskPrompt: z.custom<TaskPrompt>().describe('Writes the instructions.'),
  permissions: z
    .custom<TaskPermissions>()
    .describe('Decides each tool call that needs permission.'),
  stepMessages: z
    .custom<Pick<StepMessages, 'afterStep'>>()
    .describe('Delivers the waiting messages at each step of a chat.'),
  dashTools: z
    .custom<DashToolApproval>()
    .default(() => new PassedServerDashToolApproval())
    .describe('Allows the Dash tools of a restricted run.'),
});

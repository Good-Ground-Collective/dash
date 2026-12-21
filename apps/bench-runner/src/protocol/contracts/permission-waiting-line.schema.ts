import { z } from 'zod';

export const permissionWaitingLineSchema = z.object({
  type: z.literal('permission.waiting'),
  questionId: z.string().describe('The question the owner is asked'),
  toolName: z.string().describe('Tool whose call waits for a decision'),
  expiresAt: z.iso.datetime({ offset: true }).describe('When the wait ends'),
});

export type PermissionWaitingLine = z.infer<typeof permissionWaitingLineSchema>;

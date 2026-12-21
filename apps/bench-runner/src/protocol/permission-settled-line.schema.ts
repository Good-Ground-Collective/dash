import { z } from 'zod';

export const permissionSettledLineSchema = z.object({
  type: z.literal('permission.settled'),
  questionId: z.string().describe('The question that was settled'),
  decision: z.enum(['allow', 'deny', 'expired']).describe('How the wait ended'),
});

export type PermissionSettledLine = z.infer<typeof permissionSettledLineSchema>;

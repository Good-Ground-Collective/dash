import { z } from 'zod';

export const taskSettingsSchema = z.object({
  ownerUserId: z.uuid(),
  workspaceId: z.uuid(),
  defaultBenchId: z
    .uuid()
    .nullable()
    .describe(
      'The bench the person’s tasks in the workspace go to unless they pick another, or `null` for none.',
    ),
  updatedAt: z.date(),
});

export type TaskSettings = z.infer<typeof taskSettingsSchema>;

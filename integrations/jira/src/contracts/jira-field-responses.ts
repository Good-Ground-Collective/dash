import { z } from 'zod';

export const jiraFieldListSchema = z.array(
  z.object({
    id: z.string().min(1),
    name: z.string(),
    custom: z.boolean().default(false),
    schema: z.object({ type: z.string() }).optional(),
    scope: z
      .object({ project: z.object({ id: z.string() }).optional() })
      .optional()
      .describe('Set for a field that belongs to one team-managed space.'),
  }),
);

export type JiraField = z.infer<typeof jiraFieldListSchema>[number];

export const jiraProjectSchema = z.object({ id: z.string().min(1) });

export const jiraPrioritySchema = z.object({ name: z.string() });

export const jiraContextMappingSchema = z.object({
  contextId: z.string().min(1),
  projectId: z.string().optional(),
  isGlobalContext: z.boolean().default(false),
});

export const jiraFieldOptionSchema = z.object({
  value: z.string(),
  disabled: z.boolean().default(false),
});

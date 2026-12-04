import { z } from 'zod';

export const presenceSchema = z.object({
  away: z.boolean().describe('Whether the person has turned on I’m away.'),
  updatedAt: z.iso
    .datetime({ offset: true })
    .nullable()
    .describe('When the person last switched it. Null while they never have.'),
});

export type Presence = z.infer<typeof presenceSchema>;

export const presenceUpdateSchema = z.object({ away: z.boolean() });

export const presenceReporterParamsSchema = z.object({
  reporterName: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .describe('The agent or bench name the key reports as.'),
});

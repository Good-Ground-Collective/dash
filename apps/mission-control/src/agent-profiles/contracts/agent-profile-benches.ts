import { z } from 'zod';

const benchIdSchema = z.uuid().describe("The bench's service account id.");

export const agentProfileBenchAssignmentSchema = z.object({
  benches: z
    .array(z.object({ benchId: benchIdSchema }))
    .refine(
      (benches) =>
        new Set(benches.map(({ benchId }) => benchId)).size === benches.length,
      'each bench is listed once',
    )
    .describe(
      'Every bench the agent may run on, each listed once. It replaces the benches assigned before; an empty list removes them all.',
    ),
  defaultBenchId: benchIdSchema
    .nullish()
    .describe(
      'The bench the agent runs on unless told otherwise. It is one of `benches`, and required unless the list is empty.',
    ),
});

export type AgentProfileBenchAssignment = z.infer<
  typeof agentProfileBenchAssignmentSchema
>;

export const assignedBenchViewSchema = z.object({
  benchId: benchIdSchema,
  benchName: z.string(),
  isDefault: z.boolean(),
});

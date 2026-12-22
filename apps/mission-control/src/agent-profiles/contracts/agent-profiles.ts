import { z } from 'zod';

const timestampSchema = z.iso.datetime({ offset: true });

const agentProfileNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .describe(
    'What the agent is called: 1 to 100 characters after trimming. A person holds each name once, whatever its letter case, archived profiles included.',
  );

const personaSchema = z
  .string()
  .max(8000)
  .describe(
    'Text added to the system prompt of a run: at most 8,000 characters.',
  );

const personaEnabledSchema = z
  .boolean()
  .describe('Whether runs add the persona to their system prompt.');

const pluginsSchema = z
  .array(
    z
      .string()
      .max(200)
      .regex(/^[^@\s]+@[^@\s]+$/u, 'must be name@marketplace'),
  )
  .max(50)
  .describe(
    'The Claude Code plugins a run loads, as `name@marketplace` ids: at most 50.',
  );

export const newAgentProfileSchema = z.object({
  name: agentProfileNameSchema,
  persona: personaSchema.default(''),
  personaEnabled: personaEnabledSchema.default(true),
  plugins: pluginsSchema.default([]),
});

export type NewAgentProfile = z.infer<typeof newAgentProfileSchema>;

export const agentProfileChangesSchema = z.object({
  name: agentProfileNameSchema.optional(),
  persona: personaSchema.optional(),
  personaEnabled: personaEnabledSchema.optional(),
  plugins: pluginsSchema.optional(),
});

export type AgentProfileChanges = z.infer<typeof agentProfileChangesSchema>;

export const agentProfileParamsSchema = z.object({ id: z.uuid() });

export const agentProfileListQuerySchema = z.object({
  archived: z
    .stringbool()
    .default(false)
    .describe('`true` lists archived profiles along with the others.'),
});

export const agentProfileViewSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  persona: z.string(),
  personaEnabled: z.boolean(),
  plugins: z.array(z.string()),
  archivedAt: timestampSchema.nullable(),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
});

export type AgentProfileView = z.infer<typeof agentProfileViewSchema>;

export const agentProfileListSchema = z.object({
  profiles: z.array(agentProfileViewSchema).describe('Oldest first.'),
});

/** Sent to the owner after one of their agent profiles is created, edited, archived or unarchived, so open settings pages read them again. */
export const agentProfilesUpdatedEventType = 'agent-profiles.updated';

export const agentProfilesUpdatedEventSchema = z.object({
  id: z.uuid().describe('The agent profile that changed.'),
});

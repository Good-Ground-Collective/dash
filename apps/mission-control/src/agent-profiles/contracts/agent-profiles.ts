import { z } from 'zod';

import { agentGithubAppViewSchema } from '#src/agent-profiles/contracts/agent-github-app.ts';
import { assignedBenchViewSchema } from '#src/agent-profiles/contracts/agent-profile-benches.ts';

export const agentProfilePluginLimit = 50;

const timestampSchema = z.iso.datetime({ offset: true });

const agentProfileNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .describe(
    'What the agent is called: 1 to 100 characters after trimming. A workspace holds each name once, whatever its letter case, archived profiles included.',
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
  .max(agentProfilePluginLimit)
  .refine(
    (plugins) => new Set(plugins).size === plugins.length,
    'each plugin is listed once',
  )
  .describe(
    `The Claude Code plugins a run loads, as \`name@marketplace\` ids: at most ${agentProfilePluginLimit}, and each plugin is listed once.`,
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
  benches: z
    .array(assignedBenchViewSchema)
    .describe(
      'The benches the agent may run on, ordered by name. At most one is the default; none is until a member picks one.',
    ),
  githubApp: agentGithubAppViewSchema
    .nullable()
    .describe(
      'The GitHub App the agent acts as, without its private key. Null when none is connected or agent identities are turned off.',
    ),
  archivedAt: timestampSchema.nullable(),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
});

export type AgentProfileView = z.infer<typeof agentProfileViewSchema>;

export const agentProfileListSchema = z.object({
  profiles: z.array(agentProfileViewSchema).describe('Oldest first.'),
});

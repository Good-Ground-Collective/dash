import { z } from 'zod';

export const agentProfileNameLimit = 100;
export const agentProfilePersonaLimit = 8000;
export const agentProfilePluginLimit = 50;

export const assignedBenchSchema = z.object({
  benchId: z.string().describe('The bench’s service account id.'),
  benchName: z.string(),
  isDefault: z.boolean(),
});

export const agentProfileSchema = z.object({
  id: z.string(),
  name: z.string(),
  persona: z.string(),
  personaEnabled: z.boolean(),
  plugins: z.array(z.string()).describe('`name@marketplace` ids.'),
  benches: z.array(assignedBenchSchema),
  archivedAt: z.iso.datetime({ offset: true }).nullable(),
});

/** `GET /api/agent-profiles` on Mission Control. */
export const agentProfileListSchema = z.object({
  profiles: z.array(agentProfileSchema),
});

export type AssignedBench = z.infer<typeof assignedBenchSchema>;
export type AgentProfile = z.infer<typeof agentProfileSchema>;

export interface AgentProfileChanges {
  name?: string;
  persona?: string;
  personaEnabled?: boolean;
  plugins?: string[];
}

/** Every bench the agent may run on. `defaultBenchId` is one of them, or `null` when there are none. */
export interface AgentProfileBenchAssignment {
  benches: { benchId: string }[];
  defaultBenchId: string | null;
}

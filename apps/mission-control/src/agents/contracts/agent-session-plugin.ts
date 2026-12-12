import { z } from 'zod';

import {
  agentHeartbeatPluginSchema,
  agentHeartbeatStatusSchema,
  agentHeartbeatWorkspaceSchema,
  reporterNameSchema,
} from '#src/agents/contracts/agent-heartbeat.ts';

/** A session on a bench with the plugin version its hooks last reported. */
export const agentSessionPluginSchema = z.object({
  reportedBy: z
    .uuid()
    .describe('The service account principal whose key reported the session.'),
  sessionId: z.string(),
  reporterName: reporterNameSchema,
  harness: z.string(),
  status: agentHeartbeatStatusSchema,
  workspace: agentHeartbeatWorkspaceSchema.nullable(),
  plugin: agentHeartbeatPluginSchema,
  updatedAt: z.iso
    .datetime({ offset: true })
    .describe('When Mission Control last heard from the session.'),
});

export type AgentSessionPlugin = z.infer<typeof agentSessionPluginSchema>;

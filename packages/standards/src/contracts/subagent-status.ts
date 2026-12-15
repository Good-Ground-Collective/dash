import { z } from 'zod';

import { WireKeys } from '#src/contracts/wire-keys.js';
import { ContractDefinition } from '#src/contracts/contract-definition.js';

export const subagentHarnesses = ['claude-code', 'codex'] as const;

export const subagentStatuses = ['working', 'done', 'error'] as const;

/** The record the plugin's hooks keep for one sub-agent run, one JSON file per run, so a terminal pane can list the sub-agents it started. Readers ignore fields they don't know. */
export const subagentStatus = new ContractDefinition({
  name: 'subagent-status',
  version: '1.0',
  schema: WireKeys.looseObject({
    v: z.literal(1),
    harness: z.enum(subagentHarnesses),
    hc_terminal: z
      .string()
      .nullable()
      .describe('The terminal that started the run; null when there is none.'),
    session_id: z.string().describe('The parent session.'),
    agent_id: z.string(),
    agent_type: z.string(),
    description: z
      .string()
      .describe('The dispatch description; empty when the host sends none.'),
    ticket: z
      .string()
      .nullable()
      .describe('The ticket key found for the run; null when none was.'),
    status: z.enum(subagentStatuses),
    cwd: z.string(),
    started_at: z.string(),
    updated_at: z.string(),
    ended_at: z
      .string()
      .nullable()
      .describe('When the run finished; null while it is working.'),
  }),
});

export type SubagentStatus = z.infer<typeof subagentStatus.schema>;

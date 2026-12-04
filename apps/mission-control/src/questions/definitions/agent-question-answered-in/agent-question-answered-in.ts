import { z } from 'zod';

/** Where a person answered an agent's question. */
export const agentQuestionAnsweredIns = ['dash', 'terminal'] as const;

export const agentQuestionAnsweredInSchema = z.enum(agentQuestionAnsweredIns);

export type AgentQuestionAnsweredIn = z.infer<
  typeof agentQuestionAnsweredInSchema
>;

import { agentAnswerOutcomes } from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

/** Where an agent's question stands: waiting for a person, answered in Dash and not yet handed to the agent, handed to the agent, answered in the terminal, withdrawn by the agent, or closed by Dash. */
export const agentQuestionStatuses = [
  'open',
  'answered',
  'delivered',
  'withdrawn',
  'cancelled',
] as const;

export const agentQuestionStatusSchema = z.enum(agentQuestionStatuses);

export type AgentQuestionStatus = z.infer<typeof agentQuestionStatusSchema>;

/** The statuses an open question can be closed into without an answer given in Dash; the outcomes an `agent.answer` can name. */
export const agentQuestionOutcomes =
  agentAnswerOutcomes satisfies readonly AgentQuestionStatus[];

export type AgentQuestionOutcome = (typeof agentQuestionOutcomes)[number];

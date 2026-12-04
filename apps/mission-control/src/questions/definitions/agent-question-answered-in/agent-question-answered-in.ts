import { agentAnswerPlaces } from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

/** Where a person answered an agent's question; the places an `agent.answer` can name. */
export const agentQuestionAnsweredIns = agentAnswerPlaces;

export const agentQuestionAnsweredInSchema = z.enum(agentQuestionAnsweredIns);

export type AgentQuestionAnsweredIn = z.infer<
  typeof agentQuestionAnsweredInSchema
>;

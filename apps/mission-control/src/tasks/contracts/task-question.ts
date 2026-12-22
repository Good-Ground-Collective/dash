import { taskQuestionMax } from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

/** What a person asks a bench's agent to research: 1 to 4,000 characters, trimmed. */
export const taskQuestionSchema = z.string().trim().min(1).max(taskQuestionMax);

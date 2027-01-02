import type { EffortLevel } from '@anthropic-ai/claude-agent-sdk/core';
import { z } from 'zod';

/** The effort levels the runner passes on; a level it does not list reads as absent. */
export const effortLevels = [
  'low',
  'medium',
  'high',
  'xhigh',
  'max',
] as const satisfies readonly EffortLevel[];

export const effortLevelSchema = z.enum(effortLevels);

import type { EffortLevel } from '@anthropic-ai/claude-agent-sdk/core';
import { z } from 'zod';

/** The effort levels the runner passes on. */
export const effortLevels = [
  'low',
  'medium',
  'high',
  'xhigh',
  'max',
] as const satisfies readonly EffortLevel[];

/**
 * An effort level as a protocol line carries it. One the runner does not list reads as absent, so
 * it never makes its line invalid.
 */
export const lenientEffortLevelSchema = z
  .enum(effortLevels)
  .optional()
  .catch(undefined);

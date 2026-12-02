import { z } from 'zod';

export const activityMergeStates = [
  'clean',
  'blocked',
  'behind',
  'unstable',
  'dirty',
  'draft',
  'has_hooks',
  'unknown',
] as const;

export const activityMergeStateSchema = z.enum(activityMergeStates);

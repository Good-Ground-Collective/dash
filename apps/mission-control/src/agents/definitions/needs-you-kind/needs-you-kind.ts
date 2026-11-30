import { z } from 'zod';

export const agentNeedsYouKinds = [
  'needs_input',
  'stopped_responding',
] as const;

export const needsYouKinds = [
  ...agentNeedsYouKinds,
  'orphaned_objective',
] as const;

export const agentNeedsYouKindSchema = z
  .enum(agentNeedsYouKinds)
  .describe(
    '`needs_input` is an agent waiting on an answer. `stopped_responding` is a session the watchdog marked lost.',
  );

export const needsYouKindSchema = z
  .enum(needsYouKinds)
  .describe(
    '`needs_input` is an agent waiting on an answer. `stopped_responding` is a session the watchdog marked lost. `orphaned_objective` is an objective setting whose initiative or epic is gone from the trackers.',
  );

export type AgentNeedsYouKind = z.infer<typeof agentNeedsYouKindSchema>;
export type NeedsYouKind = z.infer<typeof needsYouKindSchema>;

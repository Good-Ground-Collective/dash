import { z } from 'zod';

export const agentNeedsYouKinds = [
  'needs_input',
  'stopped_responding',
] as const;

export const needsYouKinds = [
  ...agentNeedsYouKinds,
  'orphaned_objective',
  'jira_due_issue',
  'major_break',
] as const;

export const agentNeedsYouKindSchema = z
  .enum(agentNeedsYouKinds)
  .describe(
    '`needs_input` is an agent waiting on an answer. `stopped_responding` is a session the watchdog marked lost.',
  );

export const needsYouKindSchema = z
  .enum(needsYouKinds)
  .describe(
    '`needs_input` is an agent waiting on an answer. `stopped_responding` is a session the watchdog marked lost. `orphaned_objective` is an objective setting whose initiative or epic is gone from the trackers. `jira_due_issue` is an open Jira issue assigned to the person that is due this week or overdue. `major_break` is a watched workflow whose latest run on its repository’s default branch failed.',
  );

export type AgentNeedsYouKind = z.infer<typeof agentNeedsYouKindSchema>;
export type NeedsYouKind = z.infer<typeof needsYouKindSchema>;

import { z } from 'zod';

export const watchModeSchema = z.enum(['watch', 'ignore']);

export const watchRuleSchema = z.object({
  id: z.string(),
  repository: z
    .string()
    .default('*')
    .describe(
      'Which repositories the rule covers: a name, `owner/name` or a prefix ending in `*`. `*` is all of them.',
    ),
  pattern: z
    .string()
    .describe(
      'The check name, and on a default branch the workflow name, the rule watches.',
    ),
});

export const watchOverrideSchema = z.object({
  repository: z.string(),
  checkName: z.string(),
  mode: watchModeSchema,
});

/** `GET /integrations/github/watched-checks` on Mission Control, which every change to it answers with too. */
export const watchedChecksSchema = z.object({
  rules: z
    .array(watchRuleSchema)
    .describe('Rules, each for the repositories it names, oldest first.'),
  overrides: z
    .array(watchOverrideSchema)
    .describe('Per-repository exceptions to the rules.'),
});

export type WatchMode = z.infer<typeof watchModeSchema>;
export type WatchRule = z.infer<typeof watchRuleSchema>;
export type WatchOverride = z.infer<typeof watchOverrideSchema>;
export type WatchedChecks = z.infer<typeof watchedChecksSchema>;

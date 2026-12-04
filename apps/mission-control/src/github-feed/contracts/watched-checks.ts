import { z } from 'zod';

export const watchModeSchema = z.enum(['watch', 'ignore']);

export const watchSourceSchema = z.enum(['rule', 'repo']);

export const watchedStateSchema = z.enum([
  'failing',
  'pending',
  'passing',
  'none',
]);

export const watchPatternSchema = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .regex(/^[^*]*\*?$/u, 'Use a check name, or a prefix ending in one *')
  .describe(
    'A check name to match exactly, or a prefix ending in `*`. A lone `*` matches every check.',
  );

export const watchRepositoryPatternSchema = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .regex(/^[^*\s]*\*?$/u, 'Use a repository name, or a prefix ending in one *')
  .describe(
    'A repository to match exactly, as `owner/name` or just `name`, or a prefix ending in `*`, such as `lps-*`. A lone `*` matches every repository.',
  );

const repositoryFullNameSchema = z
  .string()
  .regex(/^[^/\s]+\/[^/\s]+$/u, 'Use the repository as owner/name');

export const watchRuleSchema = z.object({
  id: z.uuid(),
  repository: watchRepositoryPatternSchema.describe(
    'Which repositories the rule covers. `*` is all of them.',
  ),
  pattern: watchPatternSchema.describe(
    'The check name, and on a default branch the workflow name, the rule watches in the repositories it covers.',
  ),
});

export const watchOverrideSchema = z.object({
  repository: repositoryFullNameSchema,
  checkName: z.string().min(1).max(500),
  mode: watchModeSchema,
});

export const watchOverrideKeySchema = watchOverrideSchema.omit({ mode: true });

/** `GET /integrations/github/watched-checks`: the signed-in person's rules, each for the repositories it names, and their per-repository exceptions. */
export const watchedChecksSchema = z.object({
  rules: z.array(watchRuleSchema).describe('Oldest first.'),
  overrides: z
    .array(watchOverrideSchema)
    .describe('By repository, then check name.'),
});

export const addWatchRuleBodySchema = z.object({
  repository: watchRepositoryPatternSchema.default('*'),
  pattern: watchPatternSchema,
});

export const watchRuleParamsSchema = z.object({ id: z.uuid() });

export type WatchMode = z.infer<typeof watchModeSchema>;
export type WatchSource = z.infer<typeof watchSourceSchema>;
export type WatchedState = z.infer<typeof watchedStateSchema>;

/** Whether a check is watched and why: the repository's own word, the rule that covers it, or the reason nothing does. */
export type WatchVerdict =
  | { watched: true; source: 'repo' }
  | {
      watched: true;
      source: 'rule';
      rule: { repository: string; pattern: string };
    }
  | { watched: false; because: 'repository_ignored' | 'no_rule' };
export type WatchRule = z.infer<typeof watchRuleSchema>;
export type WatchOverride = z.infer<typeof watchOverrideSchema>;
export type WatchOverrideKey = z.infer<typeof watchOverrideKeySchema>;
export type WatchedChecks = z.infer<typeof watchedChecksSchema>;

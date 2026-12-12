import { z } from 'zod';
import { linkSchema } from '#lib/api/github-account-contracts.ts';

/** The person building an objective, as the tracker names them. */
export const objectiveEngineerSchema = z.object({
  name: z.string(),
  avatarUrl: linkSchema.nullable(),
  source: z.enum(['jira-epic', 'jira-idea', 'github-assignee']),
  inherited: z
    .boolean()
    .describe(
      'True only when a Jira epic took its idea’s Engineer because its own was empty.',
    ),
});

/** `GET /objectives/:id/detail`. */
export const objectiveDetailSchema = z.object({
  description: z
    .string()
    .nullable()
    .describe('Markdown, or null when the tracker has none.'),
  engineer: objectiveEngineerSchema.nullable(),
});

export type ObjectiveEngineer = z.infer<typeof objectiveEngineerSchema>;
export type ObjectiveDetail = z.infer<typeof objectiveDetailSchema>;
/** What the page shows of an objective's `GET /objectives/:id/detail` record: its engineer and description. */
export type ObjectiveProfile = ObjectiveDetail;

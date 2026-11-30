import { z } from 'zod';

export const projectsTokenParamsSchema = z.object({
  id: z.uuid().describe('The personal-account connection the token reads.'),
});

export const projectsTokenBodySchema = z.object({
  token: z
    .string()
    .trim()
    .regex(
      /^\w{20,255}$/u,
      'Expected the classic token exactly as GitHub shows it, with nothing around it.',
    )
    .describe(
      'A classic personal access token with only the read:project scope. Mission Control stores it encrypted and never returns it.',
    ),
});

/** What the web may know about a stored token. The token itself never leaves Mission Control. */
export const projectsTokenStatusSchema = z.object({
  set: z.boolean(),
  lastFour: z
    .string()
    .length(4)
    .nullable()
    .describe('The last four characters of the token, to tell tokens apart.'),
  scopes: z
    .array(z.string())
    .describe(
      'What the token could do when it was saved. Empty when there is no token.',
    ),
});

export const projectsTokenSavedSchema = projectsTokenStatusSchema.extend({
  warning: z
    .string()
    .nullable()
    .describe(
      'Set when the token can do more than Dash needs. The token is stored all the same.',
    ),
});

export type ProjectsTokenStatus = z.infer<typeof projectsTokenStatusSchema>;
export type ProjectsTokenSaved = z.infer<typeof projectsTokenSavedSchema>;

import { z } from 'zod';

/** What Mission Control says about a connection's Projects token. The token itself never reaches the page. */
export const projectsTokenStatusSchema = z.object({
  set: z.boolean(),
  lastFour: z
    .string()
    .length(4)
    .nullable()
    .describe('The last four characters, to tell one token from another.'),
  scopes: z
    .array(z.string())
    .describe('What the token could do when it was saved.'),
});

export const projectsTokenSavedSchema = projectsTokenStatusSchema.extend({
  warning: z
    .string()
    .nullable()
    .describe(
      'Set when the token can do more than Dash needs. The token is kept all the same.',
    ),
});

/** What GitHub shows for a new classic token, with only `read:project` ticked. */
export const projectsTokenPageUrl =
  'https://github.com/settings/tokens/new?scopes=read:project&description=Dash%20Projects';

export type ProjectsTokenStatus = z.infer<typeof projectsTokenStatusSchema>;
export type ProjectsTokenSaved = z.infer<typeof projectsTokenSavedSchema>;

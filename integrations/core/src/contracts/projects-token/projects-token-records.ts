import { z } from 'zod';

export const inspectedProjectsTokenSchema = z.object({
  login: z
    .string()
    .min(1)
    .describe('The account the token acts as, as the provider shows it.'),
  kind: z
    .enum(['classic', 'fine-grained'])
    .describe(
      'Fine-grained tokens cannot read Projects a personal account owns, so Dash refuses them.',
    ),
  scopes: z
    .array(z.string().min(1))
    .describe('What a classic token may do. Empty for a fine-grained one.'),
  readScope: z
    .string()
    .min(1)
    .describe(
      'The one scope that is enough to read Projects, which a token should carry alone.',
    ),
  readsProjects: z
    .boolean()
    .describe('Whether the token may read a personal account’s Projects.'),
  broaderScopes: z
    .array(z.string().min(1))
    .describe(
      'Scopes beyond reading Projects, such as access to repositories. Dash never needs them.',
    ),
});

export type InspectedProjectsToken = z.infer<
  typeof inspectedProjectsTokenSchema
>;

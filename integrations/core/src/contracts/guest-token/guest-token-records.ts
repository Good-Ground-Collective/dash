import { z } from 'zod';

import { webUrlSchema } from '#src/contracts/activity-feed-records.ts';

export const inspectedGuestTokenSchema = z.object({
  viewerLogin: z
    .string()
    .min(1)
    .describe('The person the token acts as, as the provider shows it.'),
  organization: z
    .object({
      externalId: z
        .string()
        .min(1)
        .describe('The provider’s stable id for the organization.'),
      login: z
        .string()
        .min(1)
        .describe('The organization as the provider names it.'),
      url: webUrlSchema.describe('Opens the organization in the provider.'),
    })
    .describe('The organization the person asked to read.'),
  fineGrained: z
    .boolean()
    .describe(
      'Whether the token is a fine-grained one, which a provider scopes to a single resource owner and gives no way to read check results with.',
    ),
  extraScopes: z
    .array(z.string())
    .describe(
      'The scopes a classic token carries beyond the ones Dash asks for. Empty for a fine-grained token, which has no scopes.',
    ),
  readsPrivateRepositories: z
    .boolean()
    .describe(
      'Whether the token reaches the organization’s private repositories, which a provider shows by listing at least one of them.',
    ),
  expiresAt: z.iso
    .datetime({ offset: true })
    .nullable()
    .describe('When the token stops working. Null for one that never expires.'),
});

export type InspectedGuestToken = z.infer<typeof inspectedGuestTokenSchema>;

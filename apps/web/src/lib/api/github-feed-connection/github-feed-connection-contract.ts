import { z } from 'zod';
import { githubAccountKindSchema } from '#lib/api/github-account-contracts.ts';

export const githubFeedConnectionSchema = z.object({
  id: z.string(),
  accountLogin: z.string(),
  kind: z.enum(['owned', 'guest']),
  accountKind: githubAccountKindSchema
    .nullable()
    .default(null)
    .describe(
      'Whether the account is a person or an organisation. GitHub only lets apps read an organisation’s Projects. Null for older feed responses without an account kind.',
    ),
  lastSyncedAt: z.coerce
    .date()
    .nullable()
    .describe('Null until Mission Control first reads the connection.'),
  lastError: z
    .string()
    .nullable()
    .describe(
      'Why the latest read failed. The items are then from the last good read.',
    ),
  truncated: z
    .boolean()
    .nullable()
    .describe(
      'True when the last good read hit a cap, so the items are partial. Null until the first read succeeds.',
    ),
  defaultBranchNotice: z
    .string()
    .nullable()
    .default(null)
    .describe(
      'What the last good read says about how far it reached into the repositories watch rules cover, such as repositories matched beyond the read cap. Null when it reached them all and for older feed responses without one.',
    ),
});

export type GithubFeedConnection = z.infer<typeof githubFeedConnectionSchema>;

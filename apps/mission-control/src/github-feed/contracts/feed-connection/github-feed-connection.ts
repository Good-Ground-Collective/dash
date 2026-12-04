import { z } from 'zod';

import {
  connectionKindSchema,
  githubAccountKindSchema,
} from '#src/github-feed/contracts/github-records.ts';

const timestampSchema = z.iso.datetime({ offset: true });

export const githubFeedConnectionSchema = z.object({
  id: z.uuid(),
  accountLogin: z.string().min(1),
  kind: connectionKindSchema,
  accountKind: githubAccountKindSchema.describe(
    'Whether the account is a person or an organisation. GitHub only lets apps read an organisation’s Projects.',
  ),
  lastSyncedAt: timestampSchema
    .nullable()
    .describe(
      'When Dash last read the connection in full. Null until the first read succeeds.',
    ),
  lastError: z
    .string()
    .nullable()
    .describe(
      'Why the latest read failed, or null when it succeeded. The items keep what the last good read found.',
    ),
  truncated: z
    .boolean()
    .nullable()
    .describe(
      'True when the last good read hit a page or repository cap, so the items are partial. Null until the first read succeeds.',
    ),
  defaultBranchNotice: z
    .string()
    .min(1)
    .nullable()
    .describe(
      'What the last good read says about how far it reached into the repositories watch rules cover, such as repositories matched beyond the read cap. Null when it reached them all, and for a connection that has not read any.',
    ),
});

export type GithubFeedConnection = z.infer<typeof githubFeedConnectionSchema>;

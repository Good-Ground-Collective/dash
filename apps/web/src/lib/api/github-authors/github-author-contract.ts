import { z } from 'zod';
import { linkSchema } from '#lib/api/github-account-contracts.ts';

export const authorAvatarUrlSchema = linkSchema
  .nullable()
  .default(null)
  .describe(
    'The author’s GitHub photo. Null when there is none and for older feed responses without one.',
  );

export const authorIsBotSchema = z
  .boolean()
  .default(false)
  .describe(
    'Whether the author is a bot account such as a dependency bot. False for older feed responses without it; the `[bot]` login suffix still marks those.',
  );

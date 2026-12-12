import { webUrlSchema } from '@dash/integrations-core';
import { z } from 'zod';

/** An epic's first assignees; a bad avatar URL becomes null rather than failing the read. */
export const githubEpicAssigneesSchema = z
  .object({
    nodes: z.array(
      z.object({
        login: z.string().min(1),
        name: z.string().nullish(),
        avatarUrl: webUrlSchema
          .nullable()
          .catch(null)
          .describe(
            'Null when GitHub sends no avatar or an invalid URL, so a bad avatar never fails a read.',
          ),
      }),
    ),
  })
  .nullish()
  .transform((assignees) => assignees?.nodes ?? [])
  .describe('The first few assignees, in the order GitHub lists them.');

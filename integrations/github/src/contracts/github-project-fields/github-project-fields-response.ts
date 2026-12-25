import type { MappableField } from '@dash/integrations-core';
import { z } from 'zod';

import { githubRateLimitSchema } from '#src/contracts/github-rate-limit/github-rate-limit.ts';

const kinds = new Map<string, MappableField['kind']>([
  ['SINGLE_SELECT', 'choice'],
  ['DATE', 'date'],
]);

const projectFieldSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    dataType: z.string(),
    options: z.array(z.object({ name: z.string() })).default([]),
  })
  .transform(({ id, name, dataType, options }): MappableField[] => {
    const kind = kinds.get(dataType);
    return kind === undefined
      ? []
      : [{ id, name, kind, options: options.map((option) => option.name) }];
  });

/**
 * A Project's single-select and date fields; its other kinds of field are left out. `node` is null
 * when the Project can't be read.
 */
export const githubProjectFieldsDataSchema = z.object({
  rateLimit: githubRateLimitSchema,
  node: z
    .object({
      fields: z
        .object({ nodes: z.array(projectFieldSchema) })
        .transform(({ nodes }) => nodes.flat()),
    })
    .nullable(),
});

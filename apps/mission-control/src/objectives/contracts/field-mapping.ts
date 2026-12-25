import { mappableFieldSchema } from '@dash/integrations-core';
import { z } from 'zod';

export const fieldMappingFieldsQuerySchema = z.object({
  connectionId: z.uuid(),
  scopeNodeId: z
    .string()
    .max(255)
    .regex(
      /^[A-Za-z\d][\w-]*$/u,
      'Expected a GitHub organization login or a Jira space key',
    )
    .describe('A GitHub organization’s login, or a Jira space’s key.'),
});

export const fieldMappingFieldsSchema = z.object({
  fields: z
    .array(mappableFieldSchema)
    .describe('What the scope’s priority and due date can be mapped to.'),
});

import { webUrlSchema } from '@dash/integrations-core';
import { z } from 'zod';

const avatarUrlSchema = webUrlSchema
  .nullable()
  .catch(null)
  .describe('Null when GitHub sends none, so a bad URL never fails a read.');

const accountTypeSchema = z
  .string()
  .optional()
  .describe('The account type GitHub reports, such as `User` or `Bot`.');

/** A pull request, issue or release author as the GraphQL API reports it. */
export const githubGraphqlAuthorSchema = z.object({
  login: z.string().min(1),
  __typename: accountTypeSchema,
  avatarUrl: avatarUrlSchema,
});

/** A pull request or issue author as the REST API reports it. */
export const githubRestPersonSchema = z.object({
  login: z.string().min(1),
  avatar_url: avatarUrlSchema,
  type: accountTypeSchema,
});

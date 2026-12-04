import { z } from 'zod';

export const repositoryFullNameSchema = z
  .string()
  .regex(/^[^/\s]+\/[^/\s]+$/u)
  .describe('The repository’s full name, such as `acme/app`.');

export const pullRequestNumberSchema = z
  .int()
  .positive()
  .describe('The number the repository gives the pull request.');

import { z } from 'zod';

export const jiraSiteSchema = z
  .string()
  .regex(
    /^[a-z\d](?:[a-z\d.-]*[a-z\d])?$/iu,
    'Expected a site host such as example.atlassian.net',
  );

export const jiraFetchSchema = z
  .custom<typeof fetch>((value) => value instanceof Function)
  .default(() => globalThis.fetch.bind(globalThis));

export const jiraConnectionPropsSchema = z.object({
  site: jiraSiteSchema,
  email: z.email(),
  token: z.string().min(1),
  fetch: jiraFetchSchema,
});

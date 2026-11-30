import { z } from 'zod';

/** What `GET /rest/api/3/myself` answers about the account the credentials act as. */
export const jiraMyselfSchema = z.object({
  accountId: z.string().min(1),
  displayName: z.string().min(1),
  active: z.boolean().default(true),
});

/** What Node's `fetch` throws when a name doesn't resolve: a `TypeError` whose cause carries the system error code. */
export const unresolvedHostErrorSchema = z.object({
  cause: z.object({ code: z.literal('ENOTFOUND') }),
});

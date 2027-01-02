import { z } from 'zod';

/** The headers of a Forge Remote call: the invocation token and, when the app asks for it, the app's login. */
export const forgeInvocationHeadersSchema = z
  .object({
    authorization: z.string().regex(/^Bearer \S+$/u),
    'x-forge-oauth-system': z.string().min(1).optional().catch(undefined),
  })
  .transform((headers) => ({
    token: headers.authorization.slice('Bearer '.length),
    login: headers['x-forge-oauth-system'],
  }));

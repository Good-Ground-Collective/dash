import { z } from 'zod';

/** What `GET /_edge/tenant_info` on a site answers. The cloud id becomes part of an address, so its characters are limited. */
export const jiraTenantInfoSchema = z.object({
  cloudId: z.string().regex(/^[a-z\d-]+$/iu),
});

import { z } from 'zod';

/** The App that signed the JWT, as `GET /app` answers. */
export const githubAppResponseSchema = z
  .object({ id: z.number(), slug: z.string() })
  .transform((app) => ({ appId: String(app.id), slug: app.slug }));

/** What `GET /app/installations/{installation_id}` says about whose installation it is and what it may do. */
export const githubAppInstallationResponseSchema = z
  .object({
    app_id: z.number(),
    suspended_at: z.string().nullable(),
    permissions: z.record(z.string(), z.string()).default({}),
  })
  .transform((installation) => ({
    appId: String(installation.app_id),
    suspended: installation.suspended_at !== null,
    permissions: installation.permissions,
  }));

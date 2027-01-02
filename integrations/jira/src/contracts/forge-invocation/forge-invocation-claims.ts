import { z } from 'zod';

const contextSchema = z.object({
  cloudId: z.string().min(1).optional(),
  tenantApiBaseUrl: z.string().optional(),
});

/**
 * What a Forge Invocation Token says about the call, once its signature is checked. The cloud
 * id is the call's own, else the one of the installation's context at the same base address.
 */
export const forgeInvocationClaimsSchema = z
  .object({
    iat: z.int(),
    app: z.object({
      id: z.string(),
      installationId: z.string().min(1),
      appVersion: z.union([z.string().min(1), z.int()]).transform(String),
      environment: z.object({ type: z.string() }),
      tenantApiBaseUrl: z.string(),
      installation: z.object({ contexts: z.array(contextSchema) }).optional(),
    }),
    context: z
      .object({
        cloudId: z.string().min(1).optional(),
        siteUrl: z.string().optional(),
      })
      .optional(),
  })
  .transform(({ iat, app, context }) => ({
    issuedAt: new Date(iat * 1000),
    appId: app.id,
    environment: app.environment.type,
    installationId: app.installationId,
    appVersion: app.appVersion,
    place: {
      baseUrl: app.tenantApiBaseUrl,
      siteUrl: context?.siteUrl,
      cloudId:
        context?.cloudId ??
        app.installation?.contexts.find(
          (entry) => entry.tenantApiBaseUrl === app.tenantApiBaseUrl,
        )?.cloudId,
    },
  }));

import { z } from 'zod';

export const installationPermissionsQuerySchema = z.object({
  installationId: z.string().min(1),
});

export const installationPermissionsSchema = z.object({
  pullRequests: z
    .enum(['none', 'read', 'write'])
    .describe(
      'What the app may do with pull requests in the installation. Only `write` lets it review them.',
    ),
});

export type InstallationPermissionsQuery = z.infer<
  typeof installationPermissionsQuerySchema
>;
export type InstallationPermissions = z.infer<
  typeof installationPermissionsSchema
>;

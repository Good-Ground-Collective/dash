import { z } from 'zod';

export const installationPermissionsQuerySchema = z.object({
  installationId: z.string().min(1),
});

const permissionLevelSchema = z.enum(['none', 'read', 'write']);

export const installationPermissionsSchema = z.object({
  pullRequests: permissionLevelSchema.describe(
    'What the app may do with pull requests in the installation. Only `write` lets it review them.',
  ),
  issues: permissionLevelSchema.describe(
    'What the app may do with issues in the installation.',
  ),
  organizationProjects: permissionLevelSchema.describe(
    'What the app may do with the Projects of the organization. `none` on a personal account.',
  ),
});

export type PermissionLevel = z.infer<typeof permissionLevelSchema>;
export type InstallationPermissionsQuery = z.infer<
  typeof installationPermissionsQuerySchema
>;
export type InstallationPermissions = z.infer<
  typeof installationPermissionsSchema
>;

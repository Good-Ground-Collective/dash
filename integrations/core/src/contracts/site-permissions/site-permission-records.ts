import { z } from 'zod';

/** What Dash needs an account to be allowed to do on a site. */
export const sitePermissionSchema = z.enum([
  'browse-projects',
  'create-issues',
  'edit-issues',
  'add-comments',
  'transition-issues',
  'modify-reporter',
]);

export type SitePermission = z.infer<typeof sitePermissionSchema>;

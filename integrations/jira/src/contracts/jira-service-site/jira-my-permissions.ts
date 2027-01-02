import {
  type SitePermission,
  sitePermissionSchema,
} from '@dash/integrations-core';
import { z } from 'zod';

/** Jira's name for each permission Dash needs. */
const jiraPermissionKeys = {
  'browse-projects': 'BROWSE_PROJECTS',
  'create-issues': 'CREATE_ISSUES',
  'edit-issues': 'EDIT_ISSUES',
  'add-comments': 'ADD_COMMENTS',
  'transition-issues': 'TRANSITION_ISSUES',
  'modify-reporter': 'MODIFY_REPORTER',
} as const satisfies Record<SitePermission, string>;

export const jiraPermissionsQuery = Object.values(jiraPermissionKeys).join(',');

const heldSchema = z.object({ havePermission: z.boolean() });

/**
 * What `GET /rest/api/3/mypermissions` answers with no project named, read as the permissions
 * the account has in no project. An answer that leaves one out is not usable.
 */
export const jiraMyPermissionsSchema = z
  .object({
    permissions: z.record(z.enum(jiraPermissionKeys), heldSchema),
  })
  .transform(({ permissions }) =>
    sitePermissionSchema.options.filter(
      (permission) =>
        !permissions[jiraPermissionKeys[permission]].havePermission,
    ),
  );

/** Jira's global permission to administer the site, which Dash needs of people and not of agents. */
export const jiraAdministerQuery = 'ADMINISTER';

/** What the same request answers about administering the site. */
export const jiraAdministerSchema = z
  .object({
    permissions: z.object({ [jiraAdministerQuery]: heldSchema }),
  })
  .transform(({ permissions }) => permissions.ADMINISTER.havePermission);

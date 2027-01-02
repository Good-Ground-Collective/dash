import {
  siteAppEnvironments,
  type SitePermission,
} from '@dash/integrations-core';
import { index, pgTable, text, timestamp } from 'drizzle-orm/pg-core';

/**
 * One row for each install of the Dash app on a Jira site, kept after it is removed. An
 * install belongs to a site, not to a workspace. The app's login is stored only sealed. The
 * `(site, environment)` index is for finding a site's install in one environment.
 */
export const jiraAppInstallTable = pgTable(
  'jira_app_install',
  {
    installationId: text('installation_id').primaryKey(),
    cloudId: text('cloud_id').notNull(),
    site: text('site').notNull(),
    baseUrl: text('base_url').notNull(),
    environment: text('environment', {
      enum: siteAppEnvironments,
    }).notNull(),
    appVersion: text('app_version').notNull(),
    accountId: text('account_id'),
    missingPermissions: text('missing_permissions')
      .array()
      .$type<SitePermission[]>(),
    checkedAt: timestamp('checked_at', { withTimezone: true }),
    sealedLogin: text('sealed_login'),
    loginExpiresAt: timestamp('login_expires_at', { withTimezone: true }),
    installedAt: timestamp('installed_at', { withTimezone: true }).notNull(),
    lastCallAt: timestamp('last_call_at', { withTimezone: true }).notNull(),
    removedAt: timestamp('removed_at', { withTimezone: true }),
  },
  (table) => [
    index('jira_app_install_site_idx').on(table.site, table.environment),
  ],
);

import {
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  foreignKey,
} from 'drizzle-orm/pg-core';

import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import { RowPolicies } from '#src/platform/services/database/row-policies.ts';
import { workspaceTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

/**
 * The webhook a workspace has for one Jira site. `id` is the opaque part of its callback path,
 * and its secret is sealed with the Jira token secret. The webhook belongs to the site rather
 * than to a person: deleting the connection that registered it leaves it, with `registeredBy`
 * null.
 */
export const jiraSiteWebhookTable = pgTable(
  'jira_site_webhook',
  {
    id: uuid('id').primaryKey(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspaceTable.id, { onDelete: 'cascade' }),
    site: text('site').notNull(),
    sealedSecret: text('sealed_secret').notNull(),
    jiraWebhookId: text('jira_webhook_id'),
    registeredBy: uuid('registered_by'),
    registeredAt: timestamp('registered_at', { withTimezone: true }),
    rotatedAt: timestamp('rotated_at', { withTimezone: true }),
    lastDeliveryAt: timestamp('last_delivery_at', { withTimezone: true }),
    lastDeliveryEvent: text('last_delivery_event'),
  },
  (table) => [
    foreignKey({
      name: 'jira_site_webhook_registered_by_workspace_fk',
      columns: [table.registeredBy, table.workspaceId],
      foreignColumns: [connectionTable.id, connectionTable.workspaceId],
    }).onDelete('set null'),
    uniqueIndex('jira_site_webhook_workspace_site_idx').on(
      table.workspaceId,
      table.site,
    ),
    RowPolicies.workspaceRowPolicy('jira_site_webhook_workspace'),
  ],
).enableRLS();

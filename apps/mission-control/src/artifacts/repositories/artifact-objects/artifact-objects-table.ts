import {
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

import type { ArtifactMediaType } from '#src/artifacts/contracts/artifact-records.ts';
import { serviceProfileTable } from '#src/auth/repositories/service-principals/service-principals-table.ts';
import { ServiceProfileRowPolicies } from '#src/auth/repositories/service-principals/service-profile-row-policies.ts';

/**
 * Each content file stored in the artifact bucket for a reporting principal, found by the hash the agent named it with. It is deleted with the principal's account; the object itself is keyed `<principal>/<sha256>`, so no other principal's copy is affected.
 *
 * A row is written once the bytes are in the bucket and never changes. Two versions that share a file share the row.
 */
export const artifactObjectTable = pgTable(
  'artifact_object',
  {
    serviceProfileId: uuid('service_profile_id')
      .notNull()
      .references(() => serviceProfileTable.principalId, {
        onDelete: 'cascade',
      }),
    sha256: text('sha256').notNull(),
    bytes: integer('bytes').notNull(),
    mediaType: text('media_type').$type<ArtifactMediaType>().notNull(),
    objectKey: text('object_key').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.serviceProfileId, table.sha256] }),
    ServiceProfileRowPolicies.serviceProfileRowPolicy(
      'artifact_object_workspace',
      table.serviceProfileId,
    ),
  ],
).enableRLS();

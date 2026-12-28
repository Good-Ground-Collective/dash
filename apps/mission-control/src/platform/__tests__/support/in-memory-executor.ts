import { drizzle } from 'drizzle-orm/node-postgres';

import type { DatabaseExecutor } from '#src/platform/services/database/database.ts';

/** The transaction in-memory records hand on. It has no database, so a query run on it fails. */
export const inMemoryExecutor: DatabaseExecutor = drizzle.mock();

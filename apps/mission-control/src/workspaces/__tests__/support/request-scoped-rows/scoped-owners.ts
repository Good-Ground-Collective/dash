import type { ScopedParents } from '#src/workspaces/__tests__/support/request-scoped-rows/seeded-scoped-parents.ts';

/** What the owner column of a row holds, by the parent the row hangs from. */
export class ScopedOwners {
  static workspace({ workspaceId }: ScopedParents): string {
    return workspaceId;
  }

  static connection({ connectionId }: ScopedParents): string {
    return connectionId;
  }

  static mapping({ mappingId }: ScopedParents): string {
    return mappingId;
  }
}

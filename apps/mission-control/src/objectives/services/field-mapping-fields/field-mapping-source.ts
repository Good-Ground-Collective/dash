import type { MappableField } from '@dash/integrations-core';

export interface FieldMappingScope {
  userId: string;
  workspaceId: string;
  connectionId: string;
  scopeNodeId: string;
}

/** Lists what one provider's scope can be mapped with. */
export interface FieldMappingSource {
  /** Null when the connection is neither this provider's installation nor this provider's site in the workspace. */
  fieldsOf(scope: FieldMappingScope): Promise<readonly MappableField[] | null>;
}

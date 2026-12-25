import type { MappableField } from '@dash/integrations-core';

export interface FieldMappingScope {
  userId: string;
  workspaceId: string;
  connectionId: string;
  scopeNodeId: string;
}

/** Lists what one provider's scope can be mapped with. */
export interface FieldMappingSource {
  /** Null when the connection is neither this provider's installation in the workspace nor this provider's site the person added. */
  fieldsOf(scope: FieldMappingScope): Promise<readonly MappableField[] | null>;
}

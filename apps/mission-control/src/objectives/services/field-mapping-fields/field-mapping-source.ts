import type { MappableField } from '@dash/integrations-core';

export interface FieldMappingScope {
  userId: string;
  workspaceId: string;
  connectionId: string;
  scopeNodeId: string;
}

/** Lists what one provider's scope can be mapped with. */
export interface FieldMappingSource {
  /** Null when the connection is neither this provider's installation nor a site of this provider the person added, in the workspace. */
  fieldsOf(scope: FieldMappingScope): Promise<readonly MappableField[] | null>;
}

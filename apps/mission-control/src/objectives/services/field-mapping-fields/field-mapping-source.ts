import type { MappableField } from '@dash/integrations-core';

export interface FieldMappingScope {
  workspaceId: string;
  connectionId: string;
  scopeNodeId: string;
}

/** Lists what one provider's scope can be mapped with. */
export interface FieldMappingSource {
  /** Null when the workspace has no installation or site of this provider under the connection. */
  fieldsOf(scope: FieldMappingScope): Promise<readonly MappableField[] | null>;
}

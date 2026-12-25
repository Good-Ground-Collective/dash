import type { MappableField } from '@dash/integrations-core';

export interface FieldMappingScope {
  userId: string;
  connectionId: string;
  scopeNodeId: string;
}

/** Lists what one provider's scope can be mapped with. */
export interface FieldMappingSource {
  /** Null when the connection isn't one of this provider's that the person made. */
  fieldsOf(scope: FieldMappingScope): Promise<readonly MappableField[] | null>;
}

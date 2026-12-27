import type { Priority } from '@dash/integrations-core';
import { z } from 'zod';

/** A tracker's field as a person chose it. A GitHub field's id is its name. */
export const mappedFieldSchema = z.object({
  id: z.string().min(1).max(255),
  name: z.string().min(1).max(255),
});

export type FieldMappingKind = 'priority' | 'due_date';
export type MappedField = z.infer<typeof mappedFieldSchema>;

/** A field a person chose for one kind in one scope. */
export interface FieldChoice {
  scopeNodeId: string;
  kind: FieldMappingKind;
  field: MappedField;
}

/** A raw value of a priority field in one scope, as a read met it. */
export interface SeenPriorityValue {
  scopeNodeId: string;
  fieldId: string;
  rawValue: string;
}

/** A value placed in the P1, P2 or P3 row of its scope. */
export type PlacedPriorityValue = SeenPriorityValue & { priority: Priority };

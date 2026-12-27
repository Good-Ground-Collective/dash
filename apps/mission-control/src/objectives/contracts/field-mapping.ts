import {
  mappableFieldSchema,
  type Priority,
  prioritySchema,
  providerIdSchema,
} from '@dash/integrations-core';
import { z } from 'zod';

const scopeNodeIdSchema = z
  .string()
  .max(255)
  .regex(
    /^[A-Za-z\d][\w-]*$/u,
    'Expected a GitHub organization login or a Jira space key',
  )
  .describe('A GitHub organization’s login, or a Jira space’s key.');

export const fieldMappingFieldsQuerySchema = z.object({
  connectionId: z.uuid(),
  scopeNodeId: scopeNodeIdSchema,
});

export const fieldMappingFieldsSchema = z.object({
  fields: z
    .array(mappableFieldSchema)
    .describe('What the scope’s priority and due date can be mapped to.'),
});

export const fieldMappingKindSchema = z.enum(['priority', 'due_date']);

export const priorityChoiceSchema = z
  .enum([...prioritySchema.options, 'none'])
  .describe('P1, P2 or P3, or `none` for no priority.');

const fieldIdSchema = z.string().min(1).max(255);
const rawValueSchema = z
  .string()
  .min(1)
  .max(255)
  .describe('The tracker’s own name for one value of the priority field.');

/** A tracker's field as a person chose it. A GitHub field's id is its name. */
export const mappedFieldSchema = z.object({
  id: fieldIdSchema,
  name: z.string().min(1).max(255),
});

export const priorityValueSchema = z.object({
  rawValue: rawValueSchema,
  defaultPriority: prioritySchema
    .nullable()
    .describe('What Dash’s default rule gives the value. Null for none.'),
  overridePriority: priorityChoiceSchema
    .nullable()
    .describe('What the owner chose instead. Null when they chose nothing.'),
});

/** The mapping of one GitHub organization or Jira space. */
export const fieldMappingSchema = z.object({
  connectionId: z.uuid(),
  provider: providerIdSchema,
  scopeNodeId: scopeNodeIdSchema,
  title: z.string().describe('The organization’s login or the site’s address.'),
  account: z.string().describe('The GitHub account or Jira account connected.'),
  priorityField: mappedFieldSchema.nullable(),
  dueDateField: mappedFieldSchema.nullable(),
  values: z
    .array(priorityValueSchema)
    .describe('The values Dash has seen in the chosen priority field.'),
});

export const fieldMappingsSchema = z.object({
  mappings: z.array(fieldMappingSchema),
});

const scopeFields = {
  connectionId: z.uuid(),
  scopeNodeId: scopeNodeIdSchema,
};

const fieldTargetSchema = z.object({
  setting: z.literal('field'),
  ...scopeFields,
  kind: fieldMappingKindSchema,
});

const valueTargetSchema = z.object({
  setting: z.literal('value'),
  ...scopeFields,
  fieldId: fieldIdSchema,
  rawValue: rawValueSchema,
});

export const fieldMappingChangeBodySchema = z.discriminatedUnion('setting', [
  fieldTargetSchema.extend({ field: mappedFieldSchema }),
  valueTargetSchema.extend({ priority: priorityChoiceSchema }),
]);

export const fieldMappingResetQuerySchema = z.discriminatedUnion('setting', [
  fieldTargetSchema,
  valueTargetSchema,
]);

export type FieldMappingKind = z.infer<typeof fieldMappingKindSchema>;
export type PriorityChoice = z.infer<typeof priorityChoiceSchema>;
export type MappedField = z.infer<typeof mappedFieldSchema>;
export type PriorityValue = z.infer<typeof priorityValueSchema>;
export type FieldMapping = z.infer<typeof fieldMappingSchema>;
export type FieldMappings = z.infer<typeof fieldMappingsSchema>;
export type FieldMappingChange = z.infer<typeof fieldMappingChangeBodySchema>;
export type FieldMappingTarget = z.infer<typeof fieldMappingResetQuerySchema>;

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

/** The person whose mappings are read or changed, and the workspace they are in. */
export interface FieldMappingOwner {
  userId: string;
  workspaceId: string;
}

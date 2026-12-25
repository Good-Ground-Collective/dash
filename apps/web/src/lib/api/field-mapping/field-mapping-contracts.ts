import { z } from 'zod';
import { prioritySchema } from '#lib/api/objectives-contracts.ts';

const scopeNodeIdSchema = z
  .string()
  .max(255)
  .regex(/^[A-Za-z\d][\w-]*$/u)
  .describe('A GitHub organization’s login, or a Jira space’s key.');

export const mappableFieldSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  kind: z
    .enum(['choice', 'date'])
    .describe('`choice` takes one of a set of values, `date` takes a day.'),
  options: z
    .array(z.string())
    .describe('The values of a choice field, in the tracker’s order.'),
});

/** `GET /objectives/field-mapping/fields`. */
export const fieldMappingFieldsSchema = z.object({
  fields: z
    .array(mappableFieldSchema)
    .describe('What the scope’s priority and due date can be mapped to.'),
});

export const fieldMappingKindSchema = z.enum(['priority', 'due_date']);

export const priorityChoiceSchema = z
  .enum([...prioritySchema.options, 'none'])
  .describe('P1, P2 or P3, or `none` for no priority.');

/** A tracker's field as a person chose it. A GitHub field's id is its name. */
export const mappedFieldSchema = z.object({
  id: z.string().min(1).max(255),
  name: z.string().min(1).max(255),
});

export const priorityValueSchema = z.object({
  rawValue: z
    .string()
    .min(1)
    .max(255)
    .describe('The tracker’s own name for one value of the priority field.'),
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
  provider: z.string().min(1),
  scopeNodeId: scopeNodeIdSchema,
  title: z.string().describe('The organization’s login or the site’s address.'),
  account: z.string().describe('The GitHub account or Jira account connected.'),
  priorityField: mappedFieldSchema.nullable(),
  dueDateField: mappedFieldSchema.nullable(),
  values: z
    .array(priorityValueSchema)
    .describe('The values Dash has seen in the chosen priority field.'),
});

/** `GET /objectives/field-mapping`, which changing or resetting a choice answers with too. */
export const fieldMappingsSchema = z.object({
  mappings: z.array(fieldMappingSchema),
});

export type MappableField = z.infer<typeof mappableFieldSchema>;
export type FieldMappingKind = z.infer<typeof fieldMappingKindSchema>;
export type PriorityChoice = z.infer<typeof priorityChoiceSchema>;
export type MappedField = z.infer<typeof mappedFieldSchema>;
export type PriorityValue = z.infer<typeof priorityValueSchema>;
export type FieldMapping = z.infer<typeof fieldMappingSchema>;
export type FieldMappings = z.infer<typeof fieldMappingsSchema>;

/** One GitHub organization or Jira space of one connection. */
export interface FieldMappingScope {
  connectionId: string;
  scopeNodeId: string;
}

/** A field a person chooses for priority or due date in one scope. */
export type FieldChoice = FieldMappingScope & {
  kind: FieldMappingKind;
  field: MappedField;
};

/** One value of a scope's priority field. */
export type PriorityValueTarget = FieldMappingScope & {
  fieldId: string;
  rawValue: string;
};

/** The priority a person gives one value. */
export type PriorityOverride = PriorityValueTarget & {
  priority: PriorityChoice;
};

/** The choice a reset clears: a scope's field, or the priority given to a value. */
export type FieldMappingTarget =
  | (FieldMappingScope & { setting: 'field'; kind: FieldMappingKind })
  | (PriorityValueTarget & { setting: 'value' });

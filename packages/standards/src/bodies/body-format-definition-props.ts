import { z } from 'zod';

export const bodyFormatDefinitionPropsSchema = z.object({
  name: z
    .string()
    .regex(/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/)
    .describe('A kebab-case body format name, such as `layered-body`.'),
  version: z
    .string()
    .regex(/^(0|[1-9]\d*)\.(0|[1-9]\d*)$/)
    .describe('The current `<major>.<minor>` version of this body format.'),
});

export type BodyFormatDefinitionProps<
  Name extends string,
  Schema extends z.ZodObject,
> = z.input<typeof bodyFormatDefinitionPropsSchema> & {
  name: Name;
  schema: Schema;
};

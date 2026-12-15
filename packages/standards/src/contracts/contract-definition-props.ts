import { z } from 'zod';

export const contractDefinitionPropsSchema = z.object({
  name: z
    .string()
    .regex(/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/)
    .describe('A kebab-case contract name, such as `subagent-status`.'),
  version: z
    .string()
    .regex(/^(0|[1-9]\d*)\.(0|[1-9]\d*)$/)
    .describe('The current `<major>.<minor>` version of this contract.'),
});

export type ContractDefinitionProps<
  Name extends string,
  Schema extends z.ZodObject,
> = z.input<typeof contractDefinitionPropsSchema> & {
  name: Name;
  schema: Schema;
};

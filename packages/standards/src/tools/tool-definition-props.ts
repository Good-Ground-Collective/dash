import { z } from 'zod';

export const toolDefinitionPropsSchema = z.object({
  name: z
    .string()
    .regex(/^[a-z][a-z0-9]*(_[a-z0-9]+)*$/)
    .describe('A snake_case tool name, such as `ask_human`.'),
  version: z
    .string()
    .regex(/^(0|[1-9]\d*)\.(0|[1-9]\d*)$/)
    .describe('The current `<major>.<minor>` version of this tool.'),
});

export type ToolDefinitionProps<
  Name extends string,
  Input extends z.ZodObject,
  Output extends z.ZodObject,
> = z.input<typeof toolDefinitionPropsSchema> & {
  name: Name;
  input: Input;
  output: Output;
};

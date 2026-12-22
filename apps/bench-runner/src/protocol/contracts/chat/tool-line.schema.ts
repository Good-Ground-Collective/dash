import { z } from 'zod';

export const toolLineSchema = z.object({
  type: z.literal('tool'),
  toolName: z.string().describe('Tool the agent called'),
  input: z
    .string()
    .describe('The tool input as JSON text, cut to at most 16 KiB'),
  truncated: z.boolean().describe('Whether the input was cut'),
});

export type ToolLine = z.infer<typeof toolLineSchema>;

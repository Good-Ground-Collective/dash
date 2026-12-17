import { z } from 'zod';

/** The arguments of a tool call, which arrive as JSON. */
export const toolArgumentsSchema = z.json();

export type ToolArguments = z.output<typeof toolArgumentsSchema>;

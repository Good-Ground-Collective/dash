import { z } from 'zod';

export const toolArgumentsSchema = z.json();

export type ToolArguments = z.output<typeof toolArgumentsSchema>;

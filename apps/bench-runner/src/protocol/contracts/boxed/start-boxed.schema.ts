import { z } from 'zod';

export const startBoxedSchema = z.strictObject({
  pluginPaths: z
    .array(z.string().startsWith('/'))
    .max(16)
    .describe('Absolute paths of the plugin folders the image holds'),
});

export type StartBoxed = z.infer<typeof startBoxedSchema>;

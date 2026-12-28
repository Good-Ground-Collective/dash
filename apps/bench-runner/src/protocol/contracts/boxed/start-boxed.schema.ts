import { z } from 'zod';

export const startBoxedSchema = z.strictObject({
  pluginPaths: z
    .array(z.string().startsWith('/'))
    .max(16)
    .describe('Absolute paths of the plugin folders the image holds'),
  gitAuthor: z
    .strictObject({
      name: z.string().min(1).max(1024).optional(),
      email: z.string().min(1).max(1024).optional(),
    })
    .optional()
    .describe('Who commits are by where nothing in the container says'),
});

export type StartBoxed = z.infer<typeof startBoxedSchema>;

import { z } from 'zod';

const rendererImageEnvironmentSchema = z.object({
  RENDERER_IMAGE: z
    .string()
    .min(1)
    .describe(
      'The renderer image the image test runs, such as one `bin/image` built.',
    ),
});

/** What the image test reads from the environment. */
export class RendererImageConfig {
  static fromEnvironment(): string {
    return rendererImageEnvironmentSchema.parse(process.env).RENDERER_IMAGE;
  }
}

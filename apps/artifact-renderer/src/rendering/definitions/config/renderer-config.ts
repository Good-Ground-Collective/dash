import { z } from 'zod';

const rendererEnvironmentSchema = z.object({
  MISSION_CONTROL_URL: z
    .url({ protocol: /^https?$/u })
    .transform((value) => value.replace(/\/+$/u, ''))
    .describe(
      "Mission Control's public address, including any path prefix its proxy strips.",
    ),
  ARTIFACT_RENDERER_API_KEY: z
    .string()
    .min(1)
    .describe(
      'The service account key with `artifact:render` that Mission Control answers job claims to. A secret.',
    ),
  RENDER_POLL_INTERVAL_MS: z.coerce
    .number()
    .int()
    .min(100)
    .default(2000)
    .describe('How long to wait before asking again when no job is waiting.'),
  RENDER_LOAD_TIMEOUT_MS: z.coerce
    .number()
    .int()
    .min(1000)
    .default(10_000)
    .describe('How long a page may take to load before the render fails.'),
});

const rendererSettingsSchema = rendererEnvironmentSchema.transform((env) => ({
  missionControl: {
    baseUrl: env.MISSION_CONTROL_URL,
    apiKey: env.ARTIFACT_RENDERER_API_KEY,
  },
  pollIntervalMilliseconds: env.RENDER_POLL_INTERVAL_MS,
  loadTimeoutMilliseconds: env.RENDER_LOAD_TIMEOUT_MS,
}));

export type RendererSettings = z.output<typeof rendererSettingsSchema>;

/** The renderer's configuration, read once from the environment. */
export class RendererConfig {
  static fromEnvironment(): RendererSettings {
    return rendererSettingsSchema.parse(process.env);
  }
}

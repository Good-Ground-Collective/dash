import { z } from 'zod';

const bareOriginSchema = z
  .url({ protocol: /^https?$/u })
  .refine((value) => URL.canParse(value) && new URL(value).origin === value, {
    message:
      'Expected a bare origin such as https://example.com, with no path or trailing slash',
  });

const requiredText = z.string().min(1);

const originEnvironmentSchema = z.object({
  HOST: z.string().min(1).default('0.0.0.0'),
  PORT: z.coerce.number().int().min(1).max(65_535).default(3000),
  LOG_LEVEL: z
    .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
    .default('info'),
  WEB_ORIGIN: bareOriginSchema
    .default('https://dash.doublel.studio')
    .describe('The only origin allowed to frame what this service serves.'),
  MISSION_CONTROL_URL: z
    .url({ protocol: /^https?$/u })
    .transform((value) => value.replace(/\/+$/u, ''))
    .describe(
      "Mission Control's public address, including any path prefix its proxy strips.",
    ),
  ARTIFACT_ORIGIN_API_KEY: requiredText.describe(
    'The service account key with `artifact:serve` that Mission Control answers version lookups to. A secret.',
  ),
  ARTIFACT_S3_ENDPOINT: bareOriginSchema.describe(
    "The S3 endpoint of the artifact bucket's object storage cluster.",
  ),
  ARTIFACT_S3_REGION: requiredText.describe(
    'The SigV4 signing region of the endpoint.',
  ),
  ARTIFACT_S3_BUCKET: requiredText.describe(
    'The private bucket artifact content is stored in.',
  ),
  ARTIFACT_ORIGIN_S3_ACCESS_KEY_ID: requiredText.describe(
    'The access key with read-only access to the bucket.',
  ),
  ARTIFACT_ORIGIN_S3_SECRET_ACCESS_KEY: requiredText.describe(
    'The secret half of the read-only access key. A secret.',
  ),
  APP_VERSION: z.string().optional(),
  APP_COMMIT: z.string().optional(),
});

const originSettingsSchema = originEnvironmentSchema.transform((env) => ({
  host: env.HOST,
  port: env.PORT,
  logLevel: env.LOG_LEVEL,
  webOrigin: env.WEB_ORIGIN,
  missionControl: {
    baseUrl: env.MISSION_CONTROL_URL,
    apiKey: env.ARTIFACT_ORIGIN_API_KEY,
  },
  storage: {
    endpoint: env.ARTIFACT_S3_ENDPOINT,
    region: env.ARTIFACT_S3_REGION,
    bucket: env.ARTIFACT_S3_BUCKET,
    accessKeyId: env.ARTIFACT_ORIGIN_S3_ACCESS_KEY_ID,
    secretAccessKey: env.ARTIFACT_ORIGIN_S3_SECRET_ACCESS_KEY,
  },
  build: { version: env.APP_VERSION ?? null, commit: env.APP_COMMIT ?? null },
}));

export type OriginSettings = z.output<typeof originSettingsSchema>;

/** The artifact origin's configuration, read once from the environment. */
export class OriginConfig {
  static fromEnvironment(): OriginSettings {
    return originSettingsSchema.parse(process.env);
  }
}

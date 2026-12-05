import { z } from 'zod';

export interface ArtifactStorageSettings {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  origin: string;
}

const variables = [
  'ARTIFACT_S3_ENDPOINT',
  'ARTIFACT_S3_REGION',
  'ARTIFACT_S3_BUCKET',
  'ARTIFACT_S3_ACCESS_KEY_ID',
  'ARTIFACT_S3_SECRET_ACCESS_KEY',
  'ARTIFACT_ORIGIN',
] as const;

const bareOriginSchema = z
  .url({ protocol: /^https?$/u })
  .refine((value) => URL.canParse(value) && new URL(value).origin === value, {
    message:
      'Expected a bare origin such as https://example.com, with no path or trailing slash',
  });

/** The six artifact storage variables of the environment schema. A variable left empty counts as unset, so an unfilled deploy secret reads as missing. */
export const artifactStorageVariableSchemas = {
  ARTIFACT_S3_ENDPOINT: z
    .preprocess(
      (value) => (value === '' ? undefined : value),
      bareOriginSchema.optional(),
    )
    .describe(
      "The S3 endpoint of the artifact bucket's object storage cluster.",
    ),
  ARTIFACT_S3_REGION: z
    .preprocess(
      (value) => (value === '' ? undefined : value),
      z.string().min(1).optional(),
    )
    .describe(
      'The SigV4 signing region of the endpoint, which can differ from the provider region name.',
    ),
  ARTIFACT_S3_BUCKET: z
    .preprocess(
      (value) => (value === '' ? undefined : value),
      z.string().min(1).optional(),
    )
    .describe('The private bucket artifact content is stored in.'),
  ARTIFACT_S3_ACCESS_KEY_ID: z
    .preprocess(
      (value) => (value === '' ? undefined : value),
      z.string().min(1).optional(),
    )
    .describe('The access key with read-write on the bucket.'),
  ARTIFACT_S3_SECRET_ACCESS_KEY: z
    .preprocess(
      (value) => (value === '' ? undefined : value),
      z.string().min(1).optional(),
    )
    .describe('The secret half of the access key. A secret.'),
  ARTIFACT_ORIGIN: z
    .preprocess(
      (value) => (value === '' ? undefined : value),
      bareOriginSchema.optional(),
    )
    .describe(
      'The origin that serves artifact content to browsers, which is neither the web app nor the API.',
    ),
};

type ArtifactStorageVariables = z.output<
  z.ZodObject<typeof artifactStorageVariableSchemas>
>;

/** Reads the artifact storage variables: all six or none, and all six in production. */
export class ArtifactStorageEnvironment {
  /** Adds an issue to `context` when only some of the variables are set, or when production has none. */
  static report(props: {
    env: ArtifactStorageVariables & { NODE_ENV: string };
    context: z.RefinementCtx;
  }): void {
    const { env, context } = props;
    const set = variables.filter((name) => env[name] !== undefined);

    if (set.length > 0 && set.length < variables.length) {
      context.addIssue({
        code: 'custom',
        message: `Set all of ${variables.join(', ')} for artifact storage, or none of them`,
        path: ['ARTIFACT_S3_ENDPOINT'],
      });
    } else if (set.length === 0 && env.NODE_ENV === 'production') {
      context.addIssue({
        code: 'custom',
        message: `Production needs artifact storage: set ${variables.join(', ')}`,
        path: ['ARTIFACT_S3_ENDPOINT'],
      });
    }
  }

  /** The settings, or null while none of the variables is set. */
  static settings(
    env: ArtifactStorageVariables,
  ): ArtifactStorageSettings | null {
    if (
      env.ARTIFACT_S3_ENDPOINT === undefined ||
      env.ARTIFACT_S3_REGION === undefined ||
      env.ARTIFACT_S3_BUCKET === undefined ||
      env.ARTIFACT_S3_ACCESS_KEY_ID === undefined ||
      env.ARTIFACT_S3_SECRET_ACCESS_KEY === undefined ||
      env.ARTIFACT_ORIGIN === undefined
    ) {
      return null;
    }
    return {
      endpoint: env.ARTIFACT_S3_ENDPOINT,
      region: env.ARTIFACT_S3_REGION,
      bucket: env.ARTIFACT_S3_BUCKET,
      accessKeyId: env.ARTIFACT_S3_ACCESS_KEY_ID,
      secretAccessKey: env.ARTIFACT_S3_SECRET_ACCESS_KEY,
      origin: env.ARTIFACT_ORIGIN,
    };
  }
}

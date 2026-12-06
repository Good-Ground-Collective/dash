import { z } from 'zod';

export interface GithubAppSettings {
  appId: string;
  slug: string;
  clientId: string;
  clientSecret: string;
  privateKey: string;
  webhookSecret: string;
}

/** The registered GitHub App's variables, set all together or not at all. The provider checks the values themselves. */
const variables = [
  'GITHUB_APP_ID',
  'GITHUB_APP_SLUG',
  'GITHUB_APP_CLIENT_ID',
  'GITHUB_APP_CLIENT_SECRET',
  'GITHUB_APP_PRIVATE_KEY',
  'GITHUB_WEBHOOK_SECRET',
] as const;

const optionalSecretSchema = z.string().min(1).optional();

/** The six GitHub App variables of the environment schema. */
export const githubAppVariableSchemas = {
  GITHUB_APP_ID: optionalSecretSchema,
  GITHUB_APP_SLUG: optionalSecretSchema,
  GITHUB_APP_CLIENT_ID: optionalSecretSchema,
  GITHUB_APP_CLIENT_SECRET: optionalSecretSchema,
  GITHUB_APP_PRIVATE_KEY: optionalSecretSchema,
  GITHUB_WEBHOOK_SECRET: optionalSecretSchema,
};

type GithubAppVariables = z.output<
  z.ZodObject<typeof githubAppVariableSchemas>
>;

/** Reads the GitHub App variables: all six or none, and the App's id in production. */
export class GithubAppEnvironment {
  /** Adds an issue to `context` when only some of the variables are set, or when production has no App. */
  static report(props: {
    env: GithubAppVariables & { NODE_ENV: string };
    context: z.RefinementCtx;
  }): void {
    const { env, context } = props;
    const set = variables.filter((name) => env[name] !== undefined);
    if (set.length > 0 && set.length < variables.length) {
      context.addIssue({
        code: 'custom',
        message: `Set all of ${variables.join(', ')} for the GitHub App, or none of them`,
        path: ['GITHUB_APP_ID'],
      });
    }
    if (env.NODE_ENV === 'production' && env.GITHUB_APP_ID === undefined) {
      context.addIssue({
        code: 'custom',
        message: `Production needs the GitHub App: set ${variables.join(', ')}`,
        path: ['GITHUB_APP_ID'],
      });
    }
  }

  /** The settings, or null while any of the variables is unset. */
  static settings(env: GithubAppVariables): GithubAppSettings | null {
    if (
      env.GITHUB_APP_ID === undefined ||
      env.GITHUB_APP_SLUG === undefined ||
      env.GITHUB_APP_CLIENT_ID === undefined ||
      env.GITHUB_APP_CLIENT_SECRET === undefined ||
      env.GITHUB_APP_PRIVATE_KEY === undefined ||
      env.GITHUB_WEBHOOK_SECRET === undefined
    ) {
      return null;
    }
    return {
      appId: env.GITHUB_APP_ID,
      slug: env.GITHUB_APP_SLUG,
      clientId: env.GITHUB_APP_CLIENT_ID,
      clientSecret: env.GITHUB_APP_CLIENT_SECRET,
      privateKey: env.GITHUB_APP_PRIVATE_KEY,
      webhookSecret: env.GITHUB_WEBHOOK_SECRET,
    };
  }
}

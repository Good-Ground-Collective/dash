import { z } from 'zod';

import { DatabaseTlsEnvironment } from '#src/platform/definitions/database-tls/database-tls-environment.ts';
import { GithubGuestTokenEnvironment } from '#src/platform/definitions/config/github-guest-token-environment.ts';
import { JiraTokenEnvironment } from '#src/platform/definitions/config/jira-token-environment.ts';
import {
  BriefingEnvironment,
  type BriefingPrices,
  type BriefingSettings,
  briefingVariableSchemas,
} from '#src/platform/definitions/config/briefing-environment.ts';
import {
  MentionEnvironment,
  type MentionSettings,
  mentionVariableSchemas,
} from '#src/platform/definitions/config/mention-environment.ts';
import {
  ProjectsTokenEnvironment,
  projectsTokenVariableSchemas,
} from '#src/platform/definitions/config/projects-token-environment.ts';
import { reviewBotVariableSchemas } from '#src/platform/definitions/config/review-bot-environment.ts';
import {
  ReviewPickEnvironment,
  type ReviewPickSettings,
  reviewPickVariableSchemas,
} from '#src/platform/definitions/config/review-pick-environment.ts';
import {
  SummaryEnvironment,
  type SummarySettings,
  summaryVariableSchemas,
} from '#src/platform/definitions/config/summary-environment.ts';
import {
  WebPushEnvironment,
  type WebPushSettings,
  webPushVariableSchemas,
} from '#src/platform/definitions/config/web-push-environment.ts';
import { ConfigError } from '#src/platform/errors.ts';

const productionWebOrigin = 'https://dash.doublel.studio';
const productionWebHost = new URL(productionWebOrigin).hostname;

/** The secret `.env.example` ships for local use. It is public, so production refuses it. */
export const developmentAuthSecret =
  'dev-only-placeholder-secret-not-for-deploys';

export const logLevelSchema = z.enum([
  'fatal',
  'error',
  'warn',
  'info',
  'debug',
  'trace',
  'silent',
]);

export type LogLevel = z.infer<typeof logLevelSchema>;

export const environmentSchema = z.enum(['development', 'test', 'production']);

export const postgresUrlSchema = z.url({ protocol: /^postgres(ql)?$/u });

export const webOriginSchema = z
  .url({ protocol: /^https?$/u })
  .refine((value) => URL.canParse(value) && new URL(value).origin === value, {
    message:
      'Expected a bare origin such as https://example.com, with no path or trailing slash',
  });

/** Mission Control's public address: an origin plus an optional path prefix a proxy strips, with no trailing slash, query or fragment. */
export const publicBaseUrlSchema = z.url({ protocol: /^https?$/u }).refine(
  (value) => {
    const { search, hash, href } = new URL(value);
    return !search && !hash && href.replace(/\/$/u, '') === value;
  },
  { message: 'Expected an origin with an optional path prefix' },
);

const optionalSecretSchema = z.string().min(1).optional();

/** The registered GitHub App's variables, set all together or not at all. The provider checks the values themselves. */
const githubAppVariables = [
  'GITHUB_APP_ID',
  'GITHUB_APP_SLUG',
  'GITHUB_APP_CLIENT_ID',
  'GITHUB_APP_CLIENT_SECRET',
  'GITHUB_APP_PRIVATE_KEY',
  'GITHUB_WEBHOOK_SECRET',
] as const;

export interface GithubAppSettings {
  appId: string;
  slug: string;
  clientId: string;
  clientSecret: string;
  privateKey: string;
  webhookSecret: string;
}

export const appConfigSchema = z
  .object({
    NODE_ENV: environmentSchema,
    HOST: z.string().min(1).default('127.0.0.1'),
    PORT: z
      .string()
      .regex(/^\d+$/u, 'Expected a port number')
      .transform(Number)
      .pipe(z.number().int().min(0).max(65_535))
      .default(3000),
    LOG_LEVEL: logLevelSchema.default('info'),
    DATABASE_URL: postgresUrlSchema,
    DATABASE_TLS_DIR: DatabaseTlsEnvironment.DIRECTORY_SCHEMA,
    DEV_WEB_ORIGIN: webOriginSchema.default('http://localhost:5173'),
    BETTER_AUTH_SECRET: z
      .string()
      .min(
        32,
        'Expected at least 32 characters, for example from `openssl rand -base64 32`',
      ),
    BETTER_AUTH_URL: publicBaseUrlSchema,
    APP_VERSION: z.string().optional(),
    APP_COMMIT: z.string().optional(),
    ...projectsTokenVariableSchemas,
    ...JiraTokenEnvironment.variableSchemas(),
    ...GithubGuestTokenEnvironment.variableSchemas(),
    GITHUB_APP_ID: optionalSecretSchema,
    GITHUB_APP_SLUG: optionalSecretSchema,
    GITHUB_APP_CLIENT_ID: optionalSecretSchema,
    GITHUB_APP_CLIENT_SECRET: optionalSecretSchema,
    GITHUB_APP_PRIVATE_KEY: optionalSecretSchema,
    GITHUB_WEBHOOK_SECRET: optionalSecretSchema,
    OPENAI_API_KEY: z
      .preprocess(
        (value) => (value === '' ? undefined : value),
        optionalSecretSchema,
      )
      .describe(
        'Turns the AI briefing on. Unset or empty, the briefing is off and production still boots.',
      ),
    ...webPushVariableSchemas,
    ...summaryVariableSchemas,
    ...mentionVariableSchemas,
    ...reviewPickVariableSchemas,
    ...briefingVariableSchemas,
    ...reviewBotVariableSchemas,
  })
  .refine(
    (env) => {
      const set = githubAppVariables.filter((name) => env[name] !== undefined);
      return set.length === 0 || set.length === githubAppVariables.length;
    },
    {
      message: `Set all of ${githubAppVariables.join(', ')} for the GitHub App, or none of them`,
      path: ['GITHUB_APP_ID'],
    },
  )
  .refine(
    (env) => env.NODE_ENV !== 'production' || env.GITHUB_APP_ID !== undefined,
    {
      message: `Production needs the GitHub App: set ${githubAppVariables.join(', ')}`,
      path: ['GITHUB_APP_ID'],
    },
  )
  .superRefine((env, context) => {
    WebPushEnvironment.report({ env, context });
    ProjectsTokenEnvironment.report({ env, context });
    JiraTokenEnvironment.report({ env, context });
    GithubGuestTokenEnvironment.report({ env, context });
  })
  .refine(
    (env) =>
      env.NODE_ENV !== 'production' ||
      new URL(env.BETTER_AUTH_URL).protocol === 'https:',
    {
      message: 'BETTER_AUTH_URL must use https in production',
      path: ['BETTER_AUTH_URL'],
    },
  )
  .refine(
    (env) =>
      env.NODE_ENV !== 'production' ||
      new URL(env.BETTER_AUTH_URL).hostname === productionWebHost,
    {
      message: `BETTER_AUTH_URL must be on ${productionWebHost} in production, where the host-only session cookie lives`,
      path: ['BETTER_AUTH_URL'],
    },
  )
  .refine(
    (env) =>
      env.NODE_ENV !== 'production' ||
      env.BETTER_AUTH_SECRET !== developmentAuthSecret,
    {
      message:
        'BETTER_AUTH_SECRET is the public development placeholder. Generate one, for example with `openssl rand -base64 32`',
      path: ['BETTER_AUTH_SECRET'],
    },
  )
  .transform((env) => ({
    environment: env.NODE_ENV,
    host: env.HOST,
    port: env.PORT,
    logLevel: env.LOG_LEVEL,
    databaseUrl: DatabaseTlsEnvironment.connectionUrl(
      env.DATABASE_URL,
      env.DATABASE_TLS_DIR,
    ),
    devWebOrigin: env.DEV_WEB_ORIGIN,
    authSecret: env.BETTER_AUTH_SECRET,
    projectsTokenSecret: env.PROJECTS_TOKEN_SECRET ?? null,
    jiraTokenSecret: env.JIRA_TOKEN_SECRET ?? null,
    githubGuestTokenSecret: env.GITHUB_GUEST_TOKEN_SECRET ?? null,
    reviewBotLogin: env.GITHUB_REVIEW_BOT_LOGIN,
    authBaseUrl: env.BETTER_AUTH_URL,
    build: {
      version: env.APP_VERSION?.trim() || 'dev',
      commit: env.APP_COMMIT?.trim() || null,
    },
    githubApp:
      env.GITHUB_APP_ID === undefined ||
      env.GITHUB_APP_SLUG === undefined ||
      env.GITHUB_APP_CLIENT_ID === undefined ||
      env.GITHUB_APP_CLIENT_SECRET === undefined ||
      env.GITHUB_APP_PRIVATE_KEY === undefined ||
      env.GITHUB_WEBHOOK_SECRET === undefined
        ? null
        : {
            appId: env.GITHUB_APP_ID,
            slug: env.GITHUB_APP_SLUG,
            clientId: env.GITHUB_APP_CLIENT_ID,
            clientSecret: env.GITHUB_APP_CLIENT_SECRET,
            privateKey: env.GITHUB_APP_PRIVATE_KEY,
            webhookSecret: env.GITHUB_WEBHOOK_SECRET,
          },
    webPush: WebPushEnvironment.settings(env),
    briefing: BriefingEnvironment.settings({
      env,
      apiKey: env.OPENAI_API_KEY,
    }),
    summaries: SummaryEnvironment.settings({
      env,
      apiKey: env.OPENAI_API_KEY,
    }),
    mentions: MentionEnvironment.settings({
      env,
      apiKey: env.OPENAI_API_KEY,
    }),
    reviewPicks: ReviewPickEnvironment.settings({
      env,
      apiKey: env.OPENAI_API_KEY,
    }),
  }));

export type { BriefingPrices, BriefingSettings, MentionSettings };

export type Environment = z.infer<typeof environmentSchema>;

/** Typed settings parsed once from the environment at boot. */
export class AppConfig {
  /** Service account keys start `dash_live_` in production and `dash_dev_` elsewhere, so a key shows where it works. */
  readonly apiKeyPrefix: 'dash_live_' | 'dash_dev_';
  readonly authBaseUrl: string;
  readonly authSecret: string;
  /** The release tag and commit `bin/image` bakes in. Unset, the version is `dev` and the commit null. */
  readonly build: { version: string; commit: string | null };
  /** The AI briefing's OpenAI settings, or null when `OPENAI_API_KEY` is unset or empty and the briefing is off. */
  readonly briefing: BriefingSettings | null;
  readonly corsOrigins: readonly string[];
  readonly databaseUrl: string;
  readonly environment: Environment;
  /** The GitHub App, or null outside production when it isn't configured. */
  readonly githubApp: GithubAppSettings | null;
  readonly host: string;
  /** Keys the encrypted GitHub guest tokens, or null outside production when unset and the guest connections are off. */
  readonly githubGuestTokenSecret: string | null;
  /** Keys the encrypted Jira API tokens, or null outside production when unset and the Jira sites are off. */
  readonly jiraTokenSecret: string | null;
  readonly logLevel: LogLevel;
  readonly port: number;
  /** Keys the encrypted personal Projects tokens, or null outside production when unset and the tokens are off. */
  readonly projectsTokenSecret: string | null;
  /** The review bot's login, lowercase without `[bot]`, whose latest review on a pull request's head the GitHub feed reports. */
  readonly reviewBotLogin: string;
  readonly secureCookies: boolean;
  /** The agent session summaries' OpenAI settings, or null when `OPENAI_API_KEY` is unset or empty and summaries are off. */
  readonly summaries: SummarySettings | null;
  /** The mention classifier's OpenAI settings, or null when `OPENAI_API_KEY` is unset or empty, so no mention is judged and every one is shown. */
  readonly mentions: MentionSettings | null;
  /** The Read these lines OpenAI settings, or null when `OPENAI_API_KEY` is unset or empty and no lines are picked. */
  readonly reviewPicks: ReviewPickSettings | null;
  /** The VAPID keys and contact for browser push notifications, or null outside production when they aren't configured. */
  readonly webPush: WebPushSettings | null;
  /** The web app's origin, where passkey ceremonies run: production's, or `DEV_WEB_ORIGIN` in development. */
  readonly webOrigin: string;

  /** Parses `env`, throwing a `ConfigError` that lists every problem so boot fails fast. */
  constructor(env: NodeJS.ProcessEnv) {
    const parsed = appConfigSchema.safeParse(env);
    if (!parsed.success) {
      throw new ConfigError({ details: z.prettifyError(parsed.error) });
    }
    const config = parsed.data;

    this.environment = config.environment;
    this.host = config.host;
    this.port = config.port;
    this.logLevel = config.logLevel;
    this.databaseUrl = config.databaseUrl;
    this.authSecret = config.authSecret;
    this.authBaseUrl = config.authBaseUrl;
    this.projectsTokenSecret = config.projectsTokenSecret;
    this.jiraTokenSecret = config.jiraTokenSecret;
    this.githubGuestTokenSecret = config.githubGuestTokenSecret;
    this.reviewBotLogin = config.reviewBotLogin;
    this.build = config.build;
    this.githubApp = config.githubApp;
    this.briefing = config.briefing;
    this.webPush = config.webPush;
    this.summaries = config.summaries;
    this.mentions = config.mentions;
    this.reviewPicks = config.reviewPicks;
    this.secureCookies = config.environment === 'production';
    this.apiKeyPrefix =
      config.environment === 'production' ? 'dash_live_' : 'dash_dev_';
    this.webOrigin =
      config.environment === 'development'
        ? config.devWebOrigin
        : productionWebOrigin;
    this.corsOrigins =
      config.environment === 'development'
        ? [productionWebOrigin, config.devWebOrigin]
        : [productionWebOrigin];
  }

  static fromEnvironment(): AppConfig {
    return new AppConfig(process.env);
  }
}

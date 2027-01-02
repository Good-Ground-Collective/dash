import { z } from 'zod';

import {
  ArtifactStorageEnvironment,
  type ArtifactStorageSettings,
  artifactStorageVariableSchemas,
} from '#src/platform/definitions/artifact-storage/artifact-storage-environment.ts';
import { DatabaseTlsEnvironment } from '#src/platform/definitions/database-tls/database-tls-environment.ts';
import {
  GithubAppEnvironment,
  type GithubAppSettings,
  githubAppVariableSchemas,
} from '#src/platform/definitions/github-app/github-app-environment.ts';
import {
  ApnsEnvironment,
  type ApnsSettings,
  apnsVariableSchemas,
} from '#src/platform/definitions/config/apns-environment.ts';
import {
  FlightRulesSignInEnvironment,
  type FlightRulesSignInSettings,
  flightRulesSignInVariableSchemas,
} from '#src/platform/definitions/config/flight-rules-sign-in-environment.ts';
import { JiraAppEnvironment } from '#src/platform/definitions/config/jira-app-environment.ts';
import type { JiraAppSettings } from '#src/platform/definitions/config/jira-app-environment.ts';
import { AgentAppKeyEnvironment } from '#src/platform/definitions/sealed-secrets/agent-app-key-environment.ts';
import { ClaudeTokenEnvironment } from '#src/platform/definitions/sealed-secrets/claude-token-environment.ts';
import { GithubGuestTokenEnvironment } from '#src/platform/definitions/sealed-secrets/github-guest-token-environment.ts';
import { JiraTokenEnvironment } from '#src/platform/definitions/sealed-secrets/jira-token-environment.ts';
import {
  BriefingEnvironment,
  type BriefingModels,
  type BriefingPrices,
  type BriefingSettings,
  briefingVariableSchemas,
} from '#src/platform/definitions/config/briefing-environment.ts';
import {
  BudgetDefaultsEnvironment,
  type MonthlyBudgetDefaults,
} from '#src/platform/definitions/config/budget-defaults-environment.ts';
import {
  MentionEnvironment,
  type MentionSettings,
  mentionVariableSchemas,
} from '#src/platform/definitions/config/mention-environment.ts';
import {
  ProjectsTokenEnvironment,
  projectsTokenVariableSchemas,
} from '#src/platform/definitions/sealed-secrets/projects-token-environment.ts';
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
import {
  publicBaseUrlSchema,
  webOriginSchema,
} from '#src/platform/definitions/config/web-address-schemas.ts';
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
    ...AgentAppKeyEnvironment.variableSchemas(),
    ...ClaudeTokenEnvironment.variableSchemas(),
    ...githubAppVariableSchemas,
    OPENAI_API_KEY: z
      .preprocess(
        (value) => (value === '' ? undefined : value),
        z.string().min(1).optional(),
      )
      .describe(
        'Turns the AI briefing on. Unset or empty, the briefing is off and production still boots.',
      ),
    ...webPushVariableSchemas,
    ...apnsVariableSchemas,
    ...flightRulesSignInVariableSchemas,
    ...JiraAppEnvironment.variableSchemas(),
    ...artifactStorageVariableSchemas,
    ...summaryVariableSchemas,
    ...mentionVariableSchemas,
    ...reviewPickVariableSchemas,
    ...briefingVariableSchemas,
    ...reviewBotVariableSchemas,
  })
  .superRefine((env, context) => {
    GithubAppEnvironment.report({ env, context });
    WebPushEnvironment.report({ env, context });
    ApnsEnvironment.report({ env, context });
    FlightRulesSignInEnvironment.report({ env, context });
    JiraAppEnvironment.report({ env, context });
    ArtifactStorageEnvironment.report({ env, context });
    ProjectsTokenEnvironment.report({ env, context });
    JiraTokenEnvironment.report({ env, context });
    GithubGuestTokenEnvironment.report({ env, context });
    AgentAppKeyEnvironment.report({ env, context });
    ClaudeTokenEnvironment.report({ env, context });
    BriefingEnvironment.report({ env, context });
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
    agentAppKeySecret: env.AGENT_APP_KEY_SECRET ?? null,
    claudeTokenSecret: env.CLAUDE_TOKEN_SECRET ?? null,
    reviewBotLogin: env.GITHUB_REVIEW_BOT_LOGIN,
    authBaseUrl: env.BETTER_AUTH_URL,
    build: {
      version: env.APP_VERSION?.trim() || 'dev',
      commit: env.APP_COMMIT?.trim() || null,
    },
    githubApp: GithubAppEnvironment.settings(env),
    webPush: WebPushEnvironment.settings(env),
    apns: ApnsEnvironment.settings(env),
    flightRulesSignIn: FlightRulesSignInEnvironment.settings(env),
    jiraApp: JiraAppEnvironment.settings(env),
    artifactStorage: ArtifactStorageEnvironment.settings(env),
    budgetDefaults: BudgetDefaultsEnvironment.settings(env),
    briefingModels: BriefingEnvironment.models(env),
    briefing: BriefingEnvironment.settings({
      env,
      apiKey: env.OPENAI_API_KEY,
    }),
    summaries: SummaryEnvironment.settings({ env, apiKey: env.OPENAI_API_KEY }),
    mentions: MentionEnvironment.settings({ env, apiKey: env.OPENAI_API_KEY }),
    reviewPicks: ReviewPickEnvironment.settings({
      env,
      apiKey: env.OPENAI_API_KEY,
    }),
  }));

export type { BriefingPrices, BriefingSettings, MentionSettings };

export type Environment = z.infer<typeof environmentSchema>;

/** Typed settings parsed once from the environment at boot. */
export class AppConfig {
  /** Keys the encrypted private keys of agent GitHub Apps, or null outside production when unset and the agent apps are off. */
  readonly agentAppKeySecret: string | null;
  /** Service account keys start `dash_live_` in production and `dash_dev_` elsewhere, so a key shows where it works. */
  readonly apiKeyPrefix: 'dash_live_' | 'dash_dev_';
  readonly authBaseUrl: string;
  /** The artifact bucket's S3 settings and the origin that serves its content, or null outside production when they aren't configured. */
  readonly artifactStorage: ArtifactStorageSettings | null;
  readonly authSecret: string;
  /** The release tag and commit `bin/image` bakes in. Unset, the version is `dev` and the commit null. */
  readonly build: { version: string; commit: string | null };
  /** The monthly budgets the env variables set, which a workspace can override. */
  readonly budgetDefaults: MonthlyBudgetDefaults;
  /** The AI briefing's OpenAI settings, or null when `OPENAI_API_KEY` is unset or empty and the briefing is off. */
  readonly briefing: BriefingSettings | null;
  /** The priced models a workspace may pick for its briefing, the default first. */
  readonly briefingModels: BriefingModels;
  /** Keys the encrypted Claude tokens engineers add, or null outside production when unset and the Claude tokens are off. */
  readonly claudeTokenSecret: string | null;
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
  /** The Apple Push Notification service key and app identity for native push to the iPhone app, or null when none of the four `APNS_` variables is set. */
  readonly apns: ApnsSettings | null;
  /** The Atlassian app and login secret of the flight-rules sign-in, or null when none of the three `FLIGHT_RULES_` variables is set. */
  readonly flightRulesSignIn: FlightRulesSignInSettings | null;
  /** The Dash app for Jira that may call, or null when `JIRA_APP_ID` is unset or empty. */
  readonly jiraApp: JiraAppSettings | null;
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
    this.agentAppKeySecret = config.agentAppKeySecret;
    this.claudeTokenSecret = config.claudeTokenSecret;
    this.reviewBotLogin = config.reviewBotLogin;
    this.build = config.build;
    this.githubApp = config.githubApp;
    this.budgetDefaults = config.budgetDefaults;
    this.briefing = config.briefing;
    this.briefingModels = config.briefingModels;
    this.webPush = config.webPush;
    this.apns = config.apns;
    this.flightRulesSignIn = config.flightRulesSignIn;
    this.jiraApp = config.jiraApp;
    this.artifactStorage = config.artifactStorage;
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

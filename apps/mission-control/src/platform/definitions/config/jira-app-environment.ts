import {
  type SiteAppEnvironment,
  siteAppEnvironmentSchema,
} from '@dash/integrations-core';
import { z } from 'zod';

/** The Forge app Mission Control takes calls from, and the secret that seals its logins. */
export interface JiraAppSettings {
  appId: string;
  environment: SiteAppEnvironment;
  tokenSecret: string;
  /** Where a Jira admin installs the app, or null when unset. */
  installUrl: string | null;
}

const appIdPattern =
  /^ari:cloud:ecosystem::app\/[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/u;

/** The Jira app variables of the environment schema. A variable left empty counts as unset. */
const jiraAppVariableSchemas = {
  JIRA_APP_ID: z
    .preprocess(
      (value) => (value === '' ? undefined : value),
      z
        .string()
        .regex(appIdPattern, 'Expected ari:cloud:ecosystem::app/<uuid>')
        .optional(),
    )
    .describe(
      'The full id of the Dash app for Jira. Not secret. Unset, Mission Control takes no calls from the app.',
    ),
  JIRA_APP_ENVIRONMENT: z
    .preprocess(
      (value) => (value === '' ? undefined : value),
      siteAppEnvironmentSchema.default('PRODUCTION'),
    )
    .describe('Which deployment of the app may call.'),
  JIRA_APP_INSTALL_URL: z
    .preprocess(
      (value) => (value === '' ? undefined : value),
      z
        .url({ protocol: /^https$/u, error: 'Expected an https link' })
        .optional(),
    )
    .describe(
      'The installation link of the Dash app for Jira, from Atlassian’s developer console. Unset, Dash offers no link.',
    ),
};

type JiraAppVariables = z.output<z.ZodObject<typeof jiraAppVariableSchemas>> & {
  JIRA_TOKEN_SECRET?: string | undefined;
};

/** Reads the Jira app variables: nothing is required without the app's id. */
export class JiraAppEnvironment {
  /** The variables of the environment schema, for `appConfigSchema` to spread. */
  static variableSchemas(): typeof jiraAppVariableSchemas {
    return jiraAppVariableSchemas;
  }

  /** Adds an issue to `context` when the app's id is set without the secret that seals its logins. */
  static report(props: {
    env: JiraAppVariables;
    context: z.RefinementCtx;
  }): void {
    const { env, context } = props;
    if (env.JIRA_APP_ID !== undefined && env.JIRA_TOKEN_SECRET === undefined) {
      context.addIssue({
        code: 'custom',
        message: 'JIRA_APP_ID needs JIRA_TOKEN_SECRET, which seals its logins',
        path: ['JIRA_TOKEN_SECRET'],
      });
    }
  }

  /** The settings, or null without the app's id. */
  static settings(env: JiraAppVariables): JiraAppSettings | null {
    if (env.JIRA_APP_ID === undefined || env.JIRA_TOKEN_SECRET === undefined) {
      return null;
    }
    return {
      appId: env.JIRA_APP_ID,
      environment: env.JIRA_APP_ENVIRONMENT,
      tokenSecret: env.JIRA_TOKEN_SECRET,
      installUrl: env.JIRA_APP_INSTALL_URL ?? null,
    };
  }
}

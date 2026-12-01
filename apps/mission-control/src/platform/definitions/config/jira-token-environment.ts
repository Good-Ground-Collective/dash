import { z } from 'zod';

/** The Jira token variable of the environment schema. An empty value counts as unset, so an unfilled deploy secret reads as missing. */
const jiraTokenVariableSchemas = {
  JIRA_TOKEN_SECRET: z
    .preprocess(
      (value) => (value === '' ? undefined : value),
      z
        .string()
        .min(
          32,
          'Expected at least 32 characters, for example from `openssl rand -base64 32`',
        )
        .optional(),
    )
    .describe(
      'Encrypts the API tokens people add to read their Jira sites. Required in production and never the auth secret or the Projects token secret, so replacing one never disturbs the others. Unset elsewhere, the Jira sites are off.',
    ),
};

type JiraTokenVariables = z.output<
  z.ZodObject<typeof jiraTokenVariableSchemas>
>;

/** Reads the Jira token secret: required in production, and never another secret Dash holds. */
export class JiraTokenEnvironment {
  /** The variable of the environment schema, for `appConfigSchema` to spread. */
  static variableSchemas(): typeof jiraTokenVariableSchemas {
    return jiraTokenVariableSchemas;
  }

  /** Adds an issue to `context` when production has no secret, or when it is another secret Dash holds. */
  static report(props: {
    env: JiraTokenVariables & {
      NODE_ENV: string;
      BETTER_AUTH_SECRET: string;
      PROJECTS_TOKEN_SECRET?: string | undefined;
      GITHUB_GUEST_TOKEN_SECRET?: string | undefined;
    };
    context: z.RefinementCtx;
  }): void {
    const { env, context } = props;
    if (env.NODE_ENV === 'production' && env.JIRA_TOKEN_SECRET === undefined) {
      context.addIssue({
        code: 'custom',
        message:
          'Production needs JIRA_TOKEN_SECRET, for example from `openssl rand -base64 32`',
        path: ['JIRA_TOKEN_SECRET'],
      });
    }
    if (env.JIRA_TOKEN_SECRET === env.BETTER_AUTH_SECRET) {
      context.addIssue({
        code: 'custom',
        message:
          'JIRA_TOKEN_SECRET must differ from BETTER_AUTH_SECRET: they key different data',
        path: ['JIRA_TOKEN_SECRET'],
      });
    }
    if (
      env.JIRA_TOKEN_SECRET !== undefined &&
      env.JIRA_TOKEN_SECRET === env.PROJECTS_TOKEN_SECRET
    ) {
      context.addIssue({
        code: 'custom',
        message:
          'JIRA_TOKEN_SECRET must differ from PROJECTS_TOKEN_SECRET: they key different data',
        path: ['JIRA_TOKEN_SECRET'],
      });
    }
    if (
      env.JIRA_TOKEN_SECRET !== undefined &&
      env.JIRA_TOKEN_SECRET === env.GITHUB_GUEST_TOKEN_SECRET
    ) {
      context.addIssue({
        code: 'custom',
        message:
          'JIRA_TOKEN_SECRET must differ from GITHUB_GUEST_TOKEN_SECRET: they key different data',
        path: ['JIRA_TOKEN_SECRET'],
      });
    }
  }
}

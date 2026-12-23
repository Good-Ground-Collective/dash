import { z } from 'zod';

/** The Projects token variable of the environment schema. An empty value counts as unset, so an unfilled deploy secret reads as missing. */
export const projectsTokenVariableSchemas = {
  PROJECTS_TOKEN_SECRET: z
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
      'Encrypts the personal tokens people add to read the Projects their personal GitHub account owns. Required in production and never another secret Dash holds, so replacing one never disturbs the others. Unset elsewhere, the tokens are off.',
    ),
};

type ProjectsTokenVariables = z.output<
  z.ZodObject<typeof projectsTokenVariableSchemas>
>;

/** Reads the Projects token secret: required in production, and never another secret Dash holds. */
export class ProjectsTokenEnvironment {
  /** Adds an issue to `context` when production has no secret, or when it is another secret Dash holds. */
  static report(props: {
    env: ProjectsTokenVariables & {
      NODE_ENV: string;
      BETTER_AUTH_SECRET: string;
      JIRA_TOKEN_SECRET?: string | undefined;
      GITHUB_GUEST_TOKEN_SECRET?: string | undefined;
      AGENT_APP_KEY_SECRET?: string | undefined;
      CLAUDE_TOKEN_SECRET?: string | undefined;
    };
    context: z.RefinementCtx;
  }): void {
    const { env, context } = props;
    const secret = env.PROJECTS_TOKEN_SECRET;
    if (env.NODE_ENV === 'production' && secret === undefined) {
      context.addIssue({
        code: 'custom',
        message:
          'Production needs PROJECTS_TOKEN_SECRET, for example from `openssl rand -base64 32`',
        path: ['PROJECTS_TOKEN_SECRET'],
      });
    }
    const others = [
      ['BETTER_AUTH_SECRET', env.BETTER_AUTH_SECRET],
      ['JIRA_TOKEN_SECRET', env.JIRA_TOKEN_SECRET],
      ['GITHUB_GUEST_TOKEN_SECRET', env.GITHUB_GUEST_TOKEN_SECRET],
      ['AGENT_APP_KEY_SECRET', env.AGENT_APP_KEY_SECRET],
      ['CLAUDE_TOKEN_SECRET', env.CLAUDE_TOKEN_SECRET],
    ] as const;
    for (const [name, value] of others) {
      if (secret !== undefined && secret === value) {
        context.addIssue({
          code: 'custom',
          message: `PROJECTS_TOKEN_SECRET must differ from ${name}: they key different data`,
          path: ['PROJECTS_TOKEN_SECRET'],
        });
      }
    }
  }
}

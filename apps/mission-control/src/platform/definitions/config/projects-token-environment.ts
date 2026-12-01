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
      'Encrypts the personal tokens people add to read the Projects their personal GitHub account owns. Required in production and never the auth secret, so replacing one never disturbs the other. Unset elsewhere, the tokens are off.',
    ),
};

type ProjectsTokenVariables = z.output<
  z.ZodObject<typeof projectsTokenVariableSchemas>
>;

/** Reads the Projects token secret: required in production, and never the auth secret. */
export class ProjectsTokenEnvironment {
  /** Adds an issue to `context` when production has no secret, or when it is the auth secret. */
  static report(props: {
    env: ProjectsTokenVariables & {
      NODE_ENV: string;
      BETTER_AUTH_SECRET: string;
      GITHUB_GUEST_TOKEN_SECRET?: string | undefined;
    };
    context: z.RefinementCtx;
  }): void {
    const { env, context } = props;
    if (
      env.NODE_ENV === 'production' &&
      env.PROJECTS_TOKEN_SECRET === undefined
    ) {
      context.addIssue({
        code: 'custom',
        message:
          'Production needs PROJECTS_TOKEN_SECRET, for example from `openssl rand -base64 32`',
        path: ['PROJECTS_TOKEN_SECRET'],
      });
    }
    if (env.PROJECTS_TOKEN_SECRET === env.BETTER_AUTH_SECRET) {
      context.addIssue({
        code: 'custom',
        message:
          'PROJECTS_TOKEN_SECRET must differ from BETTER_AUTH_SECRET: they key different data',
        path: ['PROJECTS_TOKEN_SECRET'],
      });
    }
    if (
      env.PROJECTS_TOKEN_SECRET !== undefined &&
      env.PROJECTS_TOKEN_SECRET === env.GITHUB_GUEST_TOKEN_SECRET
    ) {
      context.addIssue({
        code: 'custom',
        message:
          'PROJECTS_TOKEN_SECRET must differ from GITHUB_GUEST_TOKEN_SECRET: they key different data',
        path: ['PROJECTS_TOKEN_SECRET'],
      });
    }
  }
}

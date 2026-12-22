import { z } from 'zod';

/** The agent app key variable of the environment schema. An empty value counts as unset, so an unfilled deploy secret reads as missing. */
const agentAppKeyVariableSchemas = {
  AGENT_APP_KEY_SECRET: z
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
      'Encrypts the private keys of the GitHub Apps that agents act as. Required in production and never another secret Dash holds, so replacing one never disturbs the others. Unset elsewhere, the agent apps are off.',
    ),
};

type AgentAppKeyVariables = z.output<
  z.ZodObject<typeof agentAppKeyVariableSchemas>
>;

/** Reads the agent app key secret: required in production, and never another secret Dash holds. */
export class AgentAppKeyEnvironment {
  /** The variable of the environment schema, for `appConfigSchema` to spread. */
  static variableSchemas(): typeof agentAppKeyVariableSchemas {
    return agentAppKeyVariableSchemas;
  }

  /** Adds an issue to `context` when production has no secret, or when it is another secret Dash holds. */
  static report(props: {
    env: AgentAppKeyVariables & {
      NODE_ENV: string;
      BETTER_AUTH_SECRET: string;
      PROJECTS_TOKEN_SECRET?: string | undefined;
      JIRA_TOKEN_SECRET?: string | undefined;
      GITHUB_GUEST_TOKEN_SECRET?: string | undefined;
      CLAUDE_TOKEN_SECRET?: string | undefined;
    };
    context: z.RefinementCtx;
  }): void {
    const { env, context } = props;
    const secret = env.AGENT_APP_KEY_SECRET;
    if (env.NODE_ENV === 'production' && secret === undefined) {
      context.addIssue({
        code: 'custom',
        message:
          'Production needs AGENT_APP_KEY_SECRET, for example from `openssl rand -base64 32`',
        path: ['AGENT_APP_KEY_SECRET'],
      });
    }
    const others = [
      ['BETTER_AUTH_SECRET', env.BETTER_AUTH_SECRET],
      ['PROJECTS_TOKEN_SECRET', env.PROJECTS_TOKEN_SECRET],
      ['JIRA_TOKEN_SECRET', env.JIRA_TOKEN_SECRET],
      ['GITHUB_GUEST_TOKEN_SECRET', env.GITHUB_GUEST_TOKEN_SECRET],
      ['CLAUDE_TOKEN_SECRET', env.CLAUDE_TOKEN_SECRET],
    ] as const;
    for (const [name, value] of others) {
      if (secret !== undefined && secret === value) {
        context.addIssue({
          code: 'custom',
          message: `AGENT_APP_KEY_SECRET must differ from ${name}: they key different data`,
          path: ['AGENT_APP_KEY_SECRET'],
        });
      }
    }
  }
}

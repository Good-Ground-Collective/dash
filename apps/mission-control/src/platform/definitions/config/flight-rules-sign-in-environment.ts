import { z } from 'zod';

export interface FlightRulesSignInSettings {
  clientId: string;
  clientSecret: string;
  loginSecret: string;
}

const variables = [
  'FLIGHT_RULES_ATLASSIAN_CLIENT_ID',
  'FLIGHT_RULES_ATLASSIAN_CLIENT_SECRET',
  'FLIGHT_RULES_LOGIN_SECRET',
] as const;

/** The other secrets of the environment schema, none of which may double as the login secret. */
const otherSecretVariables = [
  'BETTER_AUTH_SECRET',
  'DATABASE_URL',
  'PROJECTS_TOKEN_SECRET',
  'JIRA_TOKEN_SECRET',
  'GITHUB_GUEST_TOKEN_SECRET',
  'AGENT_APP_KEY_SECRET',
  'CLAUDE_TOKEN_SECRET',
  'GITHUB_APP_CLIENT_SECRET',
  'GITHUB_APP_PRIVATE_KEY',
  'GITHUB_WEBHOOK_SECRET',
  'OPENAI_API_KEY',
  'WEB_PUSH_VAPID_PRIVATE_KEY',
  'APNS_PRIVATE_KEY',
  'ARTIFACT_S3_ACCESS_KEY_ID',
  'ARTIFACT_S3_SECRET_ACCESS_KEY',
  'FLIGHT_RULES_ATLASSIAN_CLIENT_SECRET',
] as const;

/** The three flight-rules sign-in variables of the environment schema. A variable left empty counts as unset, so an unfilled deploy secret reads as missing. */
export const flightRulesSignInVariableSchemas = {
  FLIGHT_RULES_ATLASSIAN_CLIENT_ID: z
    .preprocess(
      (value) => (value === '' ? undefined : value),
      z.string().min(1).optional(),
    )
    .describe(
      "The client ID of the Atlassian OAuth 2.0 app for flight-rules, which is not Dash's own. Not secret.",
    ),
  FLIGHT_RULES_ATLASSIAN_CLIENT_SECRET: z
    .preprocess(
      (value) => (value === '' ? undefined : value),
      z.string().min(1).optional(),
    )
    .describe('The client secret of that Atlassian app. A secret.'),
  FLIGHT_RULES_LOGIN_SECRET: z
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
      "Seals the logins handed to flight-rules users. Never another secret Dash holds, so replacing it signs them out without touching Dash's own sign-in. A secret.",
    ),
};

type FlightRulesSignInVariables = z.output<
  z.ZodObject<typeof flightRulesSignInVariableSchemas>
>;

/** Reads the flight-rules sign-in variables: all three or none, and nothing is required in any environment. */
export class FlightRulesSignInEnvironment {
  /** Adds an issue to `context` when only some of the variables are set, or when the login secret is another secret Dash holds. */
  static report(props: {
    env: FlightRulesSignInVariables &
      Partial<
        Record<(typeof otherSecretVariables)[number], string | undefined>
      >;
    context: z.RefinementCtx;
  }): void {
    const { env, context } = props;
    const missing = variables.filter((name) => env[name] === undefined);

    if (missing.length > 0 && missing.length < variables.length) {
      context.addIssue({
        code: 'custom',
        message: `Also set ${missing.join(', ')} for the flight-rules sign-in, or none of ${variables.join(', ')}`,
        path: [missing[0]!],
      });
    }

    const loginSecret = env.FLIGHT_RULES_LOGIN_SECRET;
    for (const name of otherSecretVariables) {
      if (loginSecret !== undefined && loginSecret === env[name]) {
        context.addIssue({
          code: 'custom',
          message: `FLIGHT_RULES_LOGIN_SECRET must differ from ${name}: replacing one must not disturb the other`,
          path: ['FLIGHT_RULES_LOGIN_SECRET'],
        });
      }
    }
  }

  /** The settings, or null while any of the variables is unset. */
  static settings(
    env: FlightRulesSignInVariables,
  ): FlightRulesSignInSettings | null {
    if (
      env.FLIGHT_RULES_ATLASSIAN_CLIENT_ID === undefined ||
      env.FLIGHT_RULES_ATLASSIAN_CLIENT_SECRET === undefined ||
      env.FLIGHT_RULES_LOGIN_SECRET === undefined
    ) {
      return null;
    }
    return {
      clientId: env.FLIGHT_RULES_ATLASSIAN_CLIENT_ID,
      clientSecret: env.FLIGHT_RULES_ATLASSIAN_CLIENT_SECRET,
      loginSecret: env.FLIGHT_RULES_LOGIN_SECRET,
    };
  }
}

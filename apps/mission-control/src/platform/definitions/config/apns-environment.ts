import { createPrivateKey } from 'node:crypto';

import { z } from 'zod';

export interface ApnsSettings {
  keyId: string;
  teamId: string;
  bundleId: string;
  privateKey: string;
}

const variables = [
  'APNS_KEY_ID',
  'APNS_TEAM_ID',
  'APNS_BUNDLE_ID',
  'APNS_PRIVATE_KEY',
] as const;

/** The four APNs variables of the environment schema. A variable left empty counts as unset, so an unfilled deploy secret reads as missing. */
export const apnsVariableSchemas = {
  APNS_KEY_ID: z
    .preprocess(
      (value) => (value === '' ? undefined : value),
      z
        .string()
        .regex(
          /^[A-Z0-9]{10}$/u,
          'Expected the 10-character Key ID of the APNs authentication key',
        )
        .optional(),
    )
    .describe(
      'The Key ID of the APNs authentication key Apple issued. Not secret.',
    ),
  APNS_TEAM_ID: z
    .preprocess(
      (value) => (value === '' ? undefined : value),
      z
        .string()
        .regex(
          /^[A-Z0-9]{10}$/u,
          'Expected the 10-character Team ID of the Apple Developer account',
        )
        .optional(),
    )
    .describe('The Team ID of the Apple Developer account. Not secret.'),
  APNS_BUNDLE_ID: z
    .preprocess(
      (value) => (value === '' ? undefined : value),
      z
        .string()
        .regex(
          /^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/u,
          'Expected a reverse-DNS bundle ID such as studio.example.app',
        )
        .optional(),
    )
    .describe(
      'The bundle ID of the iPhone app, which APNs requires as the topic of every notification. Not secret.',
    ),
  APNS_PRIVATE_KEY: z
    .preprocess(
      (value) => (value === '' ? undefined : value),
      z
        .string()
        .transform((value) =>
          value.includes('\n') ? value : value.replaceAll(String.raw`\n`, '\n'),
        )
        .refine((value) => {
          try {
            const key = createPrivateKey(value);
            return (
              key.asymmetricKeyType === 'ec' &&
              key.asymmetricKeyDetails?.namedCurve === 'prime256v1'
            );
          } catch {
            return false;
          }
        }, 'Expected the APNs authentication key, a P-256 (.p8) key as a PEM')
        .optional(),
    )
    .describe(
      'The APNs authentication key (.p8) that signs requests to Apple. Kamal stores its newlines as literal \\n, which are restored. A secret.',
    ),
};

type ApnsVariables = z.output<z.ZodObject<typeof apnsVariableSchemas>>;

/** Reads the APNs variables: all four or none, and nothing is required in any environment. */
export class ApnsEnvironment {
  /** Adds an issue to `context` when only some of the variables are set. */
  static report(props: { env: ApnsVariables; context: z.RefinementCtx }): void {
    const { env, context } = props;
    const set = variables.filter((name) => env[name] !== undefined);

    if (set.length > 0 && set.length < variables.length) {
      context.addIssue({
        code: 'custom',
        message: `Set all of ${variables.join(', ')} for native push, or none of them`,
        path: [variables[0]],
      });
    }
  }

  /** The settings, or null while none of the variables is set. */
  static settings(env: ApnsVariables): ApnsSettings | null {
    if (
      env.APNS_KEY_ID === undefined ||
      env.APNS_TEAM_ID === undefined ||
      env.APNS_BUNDLE_ID === undefined ||
      env.APNS_PRIVATE_KEY === undefined
    ) {
      return null;
    }
    return {
      keyId: env.APNS_KEY_ID,
      teamId: env.APNS_TEAM_ID,
      bundleId: env.APNS_BUNDLE_ID,
      privateKey: env.APNS_PRIVATE_KEY,
    };
  }
}

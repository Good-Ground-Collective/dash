import { z } from 'zod';

export interface WebPushSettings {
  publicKey: string;
  privateKey: string;
  subject: string;
}

const variables = [
  'WEB_PUSH_VAPID_PUBLIC_KEY',
  'WEB_PUSH_VAPID_PRIVATE_KEY',
  'WEB_PUSH_SUBJECT',
] as const;

/** The three web push variables of the environment schema. A variable left empty counts as unset, so an unfilled deploy secret reads as missing. */
export const webPushVariableSchemas = {
  WEB_PUSH_VAPID_PUBLIC_KEY: z
    .preprocess(
      (value) => (value === '' ? undefined : value),
      z
        .string()
        .regex(
          /^[\w-]{87}$/u,
          'Expected the 87-character URL-safe base64 public key from `web-push generate-vapid-keys`',
        )
        .optional(),
    )
    .describe(
      'The VAPID public key browsers subscribe with. Generated together with the private key; not secret.',
    ),
  WEB_PUSH_VAPID_PRIVATE_KEY: z
    .preprocess(
      (value) => (value === '' ? undefined : value),
      z
        .string()
        .regex(
          /^[\w-]{43}$/u,
          'Expected the 43-character URL-safe base64 private key from `web-push generate-vapid-keys`',
        )
        .optional(),
    )
    .describe(
      'The VAPID private key that signs every push notification. A secret.',
    ),
  WEB_PUSH_SUBJECT: z
    .preprocess(
      (value) => (value === '' ? undefined : value),
      z
        .string()
        .refine(
          (value) =>
            /^mailto:[^@\s]+@[^@\s]+$/u.test(value) ||
            (URL.canParse(value) && new URL(value).protocol === 'https:'),
          'Expected a mailto: address or an https URL push services can contact',
        )
        .optional(),
    )
    .describe(
      'Who push services should contact about this sender, as a mailto: address or an https URL.',
    ),
};

type WebPushEnvironmentValues = z.output<
  z.ZodObject<typeof webPushVariableSchemas>
>;

/** Reads the web push variables: all three or none, and all three in production. */
export class WebPushEnvironment {
  /** Adds an issue to `context` when only some of the variables are set, or when production has none. */
  static report(props: {
    env: WebPushEnvironmentValues & { NODE_ENV: string };
    context: z.RefinementCtx;
  }): void {
    const { env, context } = props;
    const set = variables.filter((name) => env[name] !== undefined);

    if (set.length > 0 && set.length < variables.length) {
      context.addIssue({
        code: 'custom',
        message: `Set all of ${variables.join(', ')} for web push, or none of them`,
        path: ['WEB_PUSH_VAPID_PUBLIC_KEY'],
      });
    } else if (set.length === 0 && env.NODE_ENV === 'production') {
      context.addIssue({
        code: 'custom',
        message: `Production needs web push: set ${variables.join(', ')}`,
        path: ['WEB_PUSH_VAPID_PUBLIC_KEY'],
      });
    }
  }

  /** The settings, or null while none of the variables is set. */
  static settings(env: WebPushEnvironmentValues): WebPushSettings | null {
    if (
      env.WEB_PUSH_VAPID_PUBLIC_KEY === undefined ||
      env.WEB_PUSH_VAPID_PRIVATE_KEY === undefined ||
      env.WEB_PUSH_SUBJECT === undefined
    ) {
      return null;
    }
    return {
      publicKey: env.WEB_PUSH_VAPID_PUBLIC_KEY,
      privateKey: env.WEB_PUSH_VAPID_PRIVATE_KEY,
      subject: env.WEB_PUSH_SUBJECT,
    };
  }
}

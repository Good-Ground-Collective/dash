import { z } from 'zod';

import { signInClockSchema } from '#src/flight-rules-sign-in/contracts/sign-in-service-props.ts';
import { SignInRefusedError } from '#src/flight-rules-sign-in/errors.ts';
import type { SignInProtection } from '#src/flight-rules-sign-in/services/sign-in-protection/sign-in-protection.ts';

const version = 1;

const signInEnvelopePropsSchema = z.object({
  purpose: z.enum(['state', 'ticket', 'login']),
  contents: z.custom<z.ZodType>(),
  lifetimeSeconds: z
    .number()
    .int()
    .positive()
    .nullable()
    .describe('How long a value is accepted, or null when it does not expire.'),
  protection: z.custom<SignInProtection>(),
  now: signInClockSchema,
});

export type SignInEnvelopeProps<Contents> = Omit<
  z.input<typeof signInEnvelopePropsSchema>,
  'contents'
> & { contents: z.ZodType<Contents> };

export interface SignInEnvelope<Contents> {
  wrap(contents: Contents): string;
  /** The contents of an unchanged, unexpired value wrapped for the same purpose. Throws `SignInRefusedError` for any other. */
  open(value: string): Contents;
}

/** Puts a purpose, a version and an expiry around the contents of a sign-in value, and protects the whole. */
export class VersionedSignInEnvelope<
  Contents,
> implements SignInEnvelope<Contents> {
  private readonly purpose: z.infer<
    typeof signInEnvelopePropsSchema
  >['purpose'];
  private readonly lifetimeSeconds: number | null;
  private readonly protection: SignInProtection;
  private readonly now: () => Date;
  private readonly wrappedSchema;

  constructor(props: SignInEnvelopeProps<Contents>) {
    const parsed = signInEnvelopePropsSchema.parse(props);
    this.purpose = parsed.purpose;
    this.lifetimeSeconds = parsed.lifetimeSeconds;
    this.protection = parsed.protection;
    this.now = parsed.now;
    this.wrappedSchema = z
      .string()
      .transform((value, context) => {
        try {
          return JSON.parse(this.protection.reveal(value));
        } catch {
          context.addIssue({ code: 'custom' });
          return z.NEVER;
        }
      })
      .pipe(
        z.object({
          purpose: z.literal(this.purpose),
          version: z.literal(version),
          expiresAt: z.number().int().nullable(),
          contents: props.contents,
        }),
      );
  }

  wrap(contents: Contents): string {
    const expiresAt =
      this.lifetimeSeconds === null
        ? null
        : Math.floor(this.now().getTime() / 1000) + this.lifetimeSeconds;
    return this.protection.protect(
      JSON.stringify({
        purpose: this.purpose,
        version,
        expiresAt,
        contents,
      }),
    );
  }

  open(value: string): Contents {
    const wrapped = this.wrappedSchema.safeParse(value);
    if (!wrapped.success || this.hasExpired(wrapped.data.expiresAt)) {
      throw new SignInRefusedError();
    }

    return wrapped.data.contents;
  }

  private hasExpired(expiresAt: number | null): boolean {
    return expiresAt !== null && expiresAt * 1000 <= this.now().getTime();
  }
}

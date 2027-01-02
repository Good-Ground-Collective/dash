import { z } from 'zod';

const jsonTextSchema = z.string().transform((text) => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
});

const secondsInAYear = 365 * 24 * 60 * 60;

/** Atlassian's refusal of a code or refresh token, told by its `error` value. */
export const atlassianRefusedLoginSchema = jsonTextSchema.pipe(
  z.object({ error: z.literal('invalid_grant') }),
);

export const atlassianTokenAnswerSchema = jsonTextSchema.pipe(
  z
    .object({
      access_token: z.string().min(1),
      expires_in: z
        .int()
        .positive()
        .max(secondsInAYear)
        .describe(
          'An access token said to last over a year is not taken as a grant, so every expiry is a valid date.',
        ),
      refresh_token: z.string().min(1).optional(),
      scope: z.string(),
    })
    .transform((answer) => ({
      accessToken: answer.access_token,
      expiresIn: answer.expires_in,
      refreshToken: answer.refresh_token ?? null,
      scope: answer.scope,
    })),
);

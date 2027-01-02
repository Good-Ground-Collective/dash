import { z } from 'zod';

const secondsInAYear = 365 * 24 * 60 * 60;

/** The form body of a token request made with a service account's client id and secret. */
export const atlassianClientCredentialsFormSchema = z
  .object({ clientId: z.string(), clientSecret: z.string() })
  .transform(({ clientId, clientSecret }) =>
    new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: clientId,
      client_secret: clientSecret,
    }).toString(),
  );

export const atlassianClientCredentialsAnswerSchema = z
  .object({
    access_token: z
      .string()
      .regex(/^[!-~]+$/u)
      .describe('Held to what a request header can carry.'),
    expires_in: z.int().positive().max(secondsInAYear),
  })
  .transform((answer) => ({
    accessToken: answer.access_token,
    expiresIn: answer.expires_in,
  }));

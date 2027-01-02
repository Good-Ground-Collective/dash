import { z } from 'zod';

const atlassianGrantRequestSchema = z.discriminatedUnion('grantType', [
  z
    .object({
      grantType: z.literal('authorization_code'),
      code: z.string(),
      redirectUri: z.string(),
      codeVerifier: z.string().optional(),
    })
    .transform((request) => ({
      grant_type: request.grantType,
      code: request.code,
      redirect_uri: request.redirectUri,
      code_verifier: request.codeVerifier,
    })),
  z
    .object({
      grantType: z.literal('refresh_token'),
      refreshToken: z.string(),
    })
    .transform((request) => ({
      grant_type: request.grantType,
      refresh_token: request.refreshToken,
    })),
]);

/** What is presented for a grant: a code, or a refresh token. */
export type AtlassianGrantRequest = z.input<typeof atlassianGrantRequestSchema>;

/** The body of a token request. Codes and refresh tokens of any text pass, for Atlassian to judge. */
export const atlassianTokenRequestSchema = z
  .object({
    clientId: z.string(),
    clientSecret: z.string(),
    grant: atlassianGrantRequestSchema,
  })
  .transform(({ clientId, clientSecret, grant }) => ({
    client_id: clientId,
    client_secret: clientSecret,
    ...grant,
  }));

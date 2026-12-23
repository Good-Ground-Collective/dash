import { createPrivateKey } from 'node:crypto';

import { z } from 'zod';

const numericIdSchema = z.string().regex(/^\d+$/u, 'Expected a numeric id');

/** A key pasted from an env file has literal `\n` where its newlines were, so the transform puts them back. */
const privateKeySchema = z
  .string()
  .min(1)
  .transform((value) =>
    value.includes('\n') ? value : value.replaceAll(String.raw`\n`, '\n'),
  )
  .refine(
    (value) => {
      try {
        return createPrivateKey(value).asymmetricKeyType === 'rsa';
      } catch {
        return false;
      }
    },
    { message: 'Expected the App private key as a PEM' },
  )
  .describe(
    'The App private key as a PEM. It is sealed at rest and never answered back.',
  );

export const agentGithubAppConnectionSchema = z.object({
  appId: numericIdSchema.describe('The numeric App ID.'),
  slug: z
    .string()
    .regex(/^[a-z\d][a-z\d-]*$/u)
    .describe('From the App URL, https://github.com/apps/<slug>.'),
  installationId: numericIdSchema.describe(
    'The numeric id of the installation the agent works through.',
  ),
  privateKey: privateKeySchema,
});

export type AgentGithubAppConnection = z.infer<
  typeof agentGithubAppConnectionSchema
>;

export const agentGithubAppViewSchema = z.object({
  appId: z.string(),
  slug: z.string(),
  installationId: z.string(),
  botLogin: z.string().describe('The login the agent acts as on GitHub.'),
  checkedAt: z.iso
    .datetime({ offset: true })
    .describe('When GitHub last vouched for the App.'),
  broken: z
    .object({ at: z.iso.datetime({ offset: true }), reason: z.string() })
    .nullable()
    .describe(
      'Set when GitHub has since refused the App, or its stored key no longer opens, until it is connected again.',
    ),
});

export const githubAppRejectedResponseSchema = z.object({
  statusCode: z.literal(422),
  code: z.literal('GITHUB_APP_REJECTED'),
  error: z.string(),
  message: z.string(),
  reason: z.enum([
    'key_mismatch',
    'installation_not_found',
    'suspended',
    'missing_permissions',
  ]),
  missing: z.array(
    z.object({ permission: z.string(), access: z.enum(['read', 'write']) }),
  ),
});

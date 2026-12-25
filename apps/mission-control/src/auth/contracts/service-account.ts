import { z } from 'zod';

import {
  apiKeyScopeSchema,
  selectableApiKeyScopeSchema,
} from '#src/auth/definitions/api-key-scopes/api-key-scopes.ts';
import { characterHueSchema } from '#src/auth/definitions/character-hues/character-hues.ts';

/** A bench id or agent name: it appears in URLs, so it is a slug. */
export const agentIdentifierSchema = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .regex(/^[\w.-]+$/u, 'Use letters, digits, dots, dashes and underscores')
  .refine(
    (value) => !/^\.+$/u.test(value),
    'Dots alone would be read as a path segment: add a letter, digit, dash or underscore',
  );

export const serviceAccountKindSchema = z
  .enum(['bench', 'agent', 'service'])
  .describe(
    'A `bench` account is one machine and may report for any agent on it. An `agent` account runs away from a bench and may report only as itself. A `service` account is infrastructure, such as the artifact origin: it has no machine or agent identity and never appears among benches or agents.',
  );

export type ServiceAccountKind = z.infer<typeof serviceAccountKindSchema>;

const scopesSchema = z
  .array(selectableApiKeyScopeSchema)
  .min(1)
  .transform((scopes) => [...new Set(scopes)]);

const accountDetailsSchema = z.object({
  name: z.string().trim().min(1).max(100),
  description: z.string().trim().min(1).max(500),
  hue: characterHueSchema
    .optional()
    .describe(
      'The colour Dash draws it in. Unset picks one from the bench id, agent name or, for a service account, its name.',
    ),
  scopes: scopesSchema.describe(
    'What the account’s keys may do, now and when rotated.',
  ),
});

export const newServiceAccountSchema = z.discriminatedUnion('kind', [
  accountDetailsSchema.extend({
    kind: z.literal('bench'),
    benchId: agentIdentifierSchema,
  }),
  accountDetailsSchema.extend({
    kind: z.literal('agent'),
    agentName: agentIdentifierSchema,
  }),
  accountDetailsSchema.extend({ kind: z.literal('service') }),
]);

export type NewServiceAccount = z.input<typeof newServiceAccountSchema>;

export const serviceAccountChangesSchema = accountDetailsSchema.extend({
  serviceAccountId: z.uuid(),
  hue: characterHueSchema
    .optional()
    .describe('The colour Dash draws it in. Unset keeps the current one.'),
  kind: serviceAccountKindSchema
    .optional()
    .describe(
      'Unset keeps the current kind. The only change accepted is a `bench` account becoming a `service` account.',
    ),
});

export type ServiceAccountChanges = z.input<typeof serviceAccountChangesSchema>;

export const newApiKeySchema = z.object({ serviceAccountId: z.uuid() });

export type NewApiKey = z.input<typeof newApiKeySchema>;

export const serviceAccountRefSchema = z.object({
  serviceAccountId: z.uuid(),
});

export const apiKeyRefSchema = z.object({ keyId: z.string().min(1) });

export const apiKeySummarySchema = z.object({
  id: z.string(),
  start: z
    .string()
    .nullable()
    .describe('The prefix and first characters, to recognise the key by.'),
  scopes: z.array(apiKeyScopeSchema),
  createdAt: z.iso.datetime({ offset: true }),
  expiresAt: z.iso
    .datetime({ offset: true })
    .nullable()
    .describe('`null` for bench and service keys, which never expire.'),
  lastUsedAt: z.iso.datetime({ offset: true }).nullable(),
});

export type ApiKeySummary = z.infer<typeof apiKeySummarySchema>;

export const issuedApiKeySchema = z.object({
  key: apiKeySummarySchema,
  secret: z
    .string()
    .describe(
      'The whole key. Only its hash is stored, so this is the one time it is shown.',
    ),
});

export type IssuedApiKey = z.infer<typeof issuedApiKeySchema>;

export const serviceAccountSchema = z.object({
  id: z.uuid(),
  kind: serviceAccountKindSchema,
  name: z.string(),
  benchId: z.string().nullable(),
  agentName: z.string().nullable(),
  description: z.string(),
  hue: characterHueSchema,
  scopes: z.array(apiKeyScopeSchema),
  createdAt: z.iso.datetime({ offset: true }),
  keys: z.array(apiKeySummarySchema),
});

export type ServiceAccount = z.infer<typeof serviceAccountSchema>;

export const serviceAccountListSchema = z.object({
  serviceAccounts: z.array(serviceAccountSchema),
});

export type ServiceAccountList = z.infer<typeof serviceAccountListSchema>;

export const createdServiceAccountSchema = z.object({
  serviceAccount: serviceAccountSchema,
  apiKey: issuedApiKeySchema,
});

export type CreatedServiceAccount = z.infer<typeof createdServiceAccountSchema>;

/** Who an API key speaks for, as routes see it. A `service` caller has no bench or agent identity, so routes that act for a bench or an agent refuse it. */
export const agentCallerSchema = z.object({
  principalId: z.uuid(),
  workspaceId: z
    .uuid()
    .describe(
      'The workspace the account belongs to, which the caller acts in.',
    ),
  keyId: z.string(),
  scopes: z.array(apiKeyScopeSchema),
  hue: characterHueSchema.describe(
    'The colour Dash draws the account in, so what it reports shows in it.',
  ),
  account: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('bench'), benchId: z.string() }),
    z.object({ kind: z.literal('agent'), agentName: z.string() }),
    z.object({ kind: z.literal('service') }),
  ]),
});

export type AgentCaller = z.infer<typeof agentCallerSchema>;

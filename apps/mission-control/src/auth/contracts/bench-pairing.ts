import { z } from 'zod';

import type { IssuedApiKey } from '#src/auth/contracts/service-account.ts';
import {
  type ApiKeyScope,
  apiKeyScopeSchema,
} from '#src/auth/definitions/api-key-scopes/api-key-scopes.ts';
import { agentIdentifierSchema } from '#src/auth/contracts/service-account.ts';

/** The only device client Mission Control pairs: the daemon that runs on a bench. */
export const benchDaemonClientId = 'dash-bench-daemon';

export const deviceGrantType = 'urn:ietf:params:oauth:grant-type:device_code';

export const pairingRequestStatusSchema = z.enum([
  'pending',
  'approved',
  'denied',
]);

export type PairingRequestStatus = z.infer<typeof pairingRequestStatusSchema>;

/** A code as the bench shows it, in any case and with or without the dash: eight characters from the alphabet the device-authorization plugin generates. */
export const userCodeSchema = z
  .string()
  .transform((value) => value.replaceAll(/[^a-zA-Z0-9]/gu, '').toUpperCase())
  .pipe(z.string().regex(/^[A-HJ-NP-Z2-9]{8}$/u));

/** The code the way people read it aloud: `KXQF-7HPM`. */
export const displayedUserCodeSchema = userCodeSchema.transform(
  (code) => `${code.slice(0, 4)}-${code.slice(4)}`,
);

const nullableText = z
  .string()
  .nullish()
  .transform((value) => value ?? null);

/** A row of the device-code model, as far as Dash reads it. */
export const storedPairingRequestSchema = z
  .object({
    id: z.string(),
    userCode: z.string(),
    userId: nullableText,
    expiresAt: z.coerce.date(),
    status: pairingRequestStatusSchema,
    benchId: nullableText,
    harnessUpdate: z
      .boolean()
      .nullish()
      .transform((value) => value ?? false),
    tasks: z
      .boolean()
      .nullish()
      .transform((value) => value ?? false),
  })
  .transform(({ userId, ...request }) => ({
    ...request,
    claimedBy: userId,
  }));

/** A bench's request to pair, and who has claimed it. */
export type PairingRequest = z.output<typeof storedPairingRequestSchema>;

export const pairingCodeInputSchema = z
  .string()
  .trim()
  .min(1)
  .max(32)
  .describe('The code the bench shows, such as `KXQF-7HPM`.');

export const benchDecisionSchema = z.object({
  userCode: pairingCodeInputSchema,
});

export const benchApprovalSchema = benchDecisionSchema.extend({
  benchId: agentIdentifierSchema.describe(
    'The bench account to pair. An existing one has its keys replaced.',
  ),
  harnessUpdate: z
    .boolean()
    .default(false)
    .describe(
      'Lets Dash run harness updates on this bench. Granted only here, never from the service accounts page.',
    ),
  tasks: z
    .boolean()
    .default(false)
    .describe(
      'Lets Dash run research tasks on this bench, with a full agent and a shell. Granted only here, never from the service accounts page.',
    ),
});

export type BenchApproval = z.input<typeof benchApprovalSchema>;

export const pairingLookupSchema = z.object({
  userCode: displayedUserCodeSchema,
  status: pairingRequestStatusSchema,
  expiresAt: z.iso.datetime({ offset: true }),
});

export type PairingLookup = z.infer<typeof pairingLookupSchema>;

/** What the daemon sends to collect its key, in the field names RFC 8628 gives a device. */
export const keyRequestSchema = z
  .object({
    grant_type: z.literal(deviceGrantType),
    device_code: z.string().min(1),
    client_id: z.literal(benchDaemonClientId),
  })
  .transform((body) => ({
    deviceCode: body.device_code,
    clientId: body.client_id,
  }));

/** What a bench asks for a code with: its client id, and a person only when something wrongly names one. */
export const deviceCodeRequestSchema = z
  .object({ client_id: z.string().optional(), user_id: z.string().optional() })
  .transform((wire) => ({ clientId: wire.client_id, userId: wire.user_id }));

/** The body a bench posts to ask for a code, in RFC 8628's field names. */
export const codeRequestWireSchema = z
  .object({
    clientId: z.string().default(benchDaemonClientId),
    userId: z.string().optional(),
  })
  .transform((request) => ({
    client_id: request.clientId,
    user_id: request.userId,
  }));

/** The body a bench posts to collect its key, in RFC 8628's field names. */
export const keyRequestWireSchema = z
  .object({
    grantType: z.string().default(deviceGrantType),
    deviceCode: z.string().optional(),
    clientId: z.string().default(benchDaemonClientId),
  })
  .transform((request) => ({
    grant_type: request.grantType,
    device_code: request.deviceCode,
    client_id: request.clientId,
  }));

/** An error answer in the OAuth device flow's shape, as the daemon reads it. */
export const deviceFlowRefusalSchema = z
  .object({
    error: z.string(),
    error_description: z.string(),
  })
  .transform((wire) => ({
    error: wire.error,
    errorDescription: wire.error_description,
  }));

export const pairedBenchSchema = z.object({
  apiKey: z
    .string()
    .describe(
      'The whole key. Only its hash is stored, so the bench receives it once, straight from this answer.',
    ),
  benchId: agentIdentifierSchema,
  scopes: z.array(apiKeyScopeSchema),
  rotated: z
    .boolean()
    .describe(
      'Whether the bench was already paired, so its old keys are gone.',
    ),
});

export type PairedBench = z.infer<typeof pairedBenchSchema>;

/** A bench's account after pairing: the one key it now holds, and what that key may do. */
export interface PairedBenchAccount {
  apiKey: IssuedApiKey;
  scopes: ApiKeyScope[];
  rotated: boolean;
}

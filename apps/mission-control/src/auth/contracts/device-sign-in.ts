import { z } from 'zod';

import {
  devicePlatformSchema,
  deviceSummarySchema,
} from '#src/auth/contracts/device-token.ts';

export const mintDeviceTokenRequestSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .describe('What the person calls this phone, such as "Seth\'s iPhone".'),
  platform: devicePlatformSchema,
});

export type MintDeviceTokenRequest = z.input<
  typeof mintDeviceTokenRequestSchema
>;

/** A date that crosses the wire as an ISO string: `encode` writes it, `parse` reads it back. */
const wireDateSchema = z.codec(z.iso.datetime({ offset: true }), z.date(), {
  decode: (iso) => new Date(iso),
  encode: (date) => date.toISOString(),
});

export const mintedDeviceSchema = deviceSummarySchema
  .pick({ id: true, name: true, platform: true })
  .extend({ createdAt: wireDateSchema });

export const mintDeviceTokenResponseSchema = z.object({
  token: z
    .string()
    .describe(
      'The plaintext bearer token. It is returned once, here, and only its hash is stored.',
    ),
  device: mintedDeviceSchema,
});

export type MintDeviceTokenResponse = z.output<
  typeof mintDeviceTokenResponseSchema
>;

export const deviceListItemSchema = deviceSummarySchema.extend({
  createdAt: wireDateSchema,
  lastUsedAt: wireDateSchema.nullable(),
});

export const deviceListResponseSchema = z.object({
  devices: z
    .array(deviceListItemSchema)
    .describe("The person's devices, oldest first."),
});

export type DeviceListResponse = z.infer<typeof deviceListResponseSchema>;

export const revokeDeviceRequestSchema = z.object({
  deviceId: z.string().describe('The device to sign out and forget.'),
});

export type RevokeDeviceRequest = z.infer<typeof revokeDeviceRequestSchema>;

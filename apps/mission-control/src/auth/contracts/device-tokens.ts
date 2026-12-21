import { z } from 'zod';

import { devicePlatformSchema } from '#src/auth/contracts/device-token.ts';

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

export const mintedDeviceSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  platform: devicePlatformSchema,
  createdAt: z.iso.datetime({ offset: true }),
});

export const mintDeviceTokenResponseSchema = z.object({
  token: z
    .string()
    .describe(
      'The plaintext bearer token. It is returned once, here, and only its hash is stored.',
    ),
  device: mintedDeviceSchema,
});

export type MintDeviceTokenResponse = z.infer<
  typeof mintDeviceTokenResponseSchema
>;

export const deviceListItemSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  platform: devicePlatformSchema,
  tokenStart: z
    .string()
    .describe('The token prefix and its first characters, to recognise it by.'),
  createdAt: z.iso.datetime({ offset: true }),
  lastUsedAt: z.iso.datetime({ offset: true }).nullable(),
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

import { z } from 'zod';

export const devicePlatformSchema = z
  .enum(['ios'])
  .describe('The kind of phone a device token belongs to.');

export type DevicePlatform = z.infer<typeof devicePlatformSchema>;

export const deviceSummarySchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  platform: devicePlatformSchema,
  tokenStart: z
    .string()
    .describe('The token prefix and its first characters, to recognise it by.'),
  createdAt: z.date(),
  lastUsedAt: z.date().nullable(),
});

export type DeviceSummary = z.infer<typeof deviceSummarySchema>;

export const issuedDeviceSchema = deviceSummarySchema.extend({
  token: z
    .string()
    .describe('The plaintext bearer token. It is returned only once.'),
});

export type IssuedDevice = z.infer<typeof issuedDeviceSchema>;

export const verifiedDeviceSchema = z.object({
  deviceId: z.string().uuid(),
  personId: z.string().uuid(),
  workspaceId: z
    .string()
    .uuid()
    .nullable()
    .describe('The workspace the phone is acting in.'),
});

export type VerifiedDevice = z.infer<typeof verifiedDeviceSchema>;

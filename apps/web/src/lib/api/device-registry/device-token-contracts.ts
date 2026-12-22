import { z } from 'zod';

export const deviceTokenSchema = z.object({
  id: z.string(),
  name: z
    .string()
    .nullish()
    .describe('What the person called the phone. Absent for an unnamed one.'),
  platform: z
    .string()
    .catch('unknown')
    .describe(
      'The kind of phone, such as `ios`. A platform this build doesn’t know still lists.',
    ),
  createdAt: z.coerce.date(),
  lastUsedAt: z.coerce.date().nullable(),
});

export const deviceTokenListSchema = z.object({
  devices: z.array(deviceTokenSchema),
});

export type DeviceToken = z.infer<typeof deviceTokenSchema>;

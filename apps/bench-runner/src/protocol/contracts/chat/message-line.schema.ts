import { z } from 'zod';

import { messageSettingsSchema } from '#src/protocol/contracts/settings/message-settings.schema.ts';

export const imageMediaTypes = [
  'image/png',
  'image/jpeg',
  'image/webp',
] as const;

export const messageLineSchema = z
  .object({
    type: z.literal('message'),
    id: z
      .string()
      .min(1)
      .max(128)
      .describe(
        'Id the runner echoes in message.ack once the message is queued',
      ),
    text: z.string().describe('What the owner wrote, trusted owner input'),
    images: z
      .array(
        z.object({
          mediaType: z.enum(imageMediaTypes).describe('Format of the image'),
          data: z.string().min(1).describe('The image bytes, base64 encoded'),
        }),
      )
      .max(4)
      .default([])
      .describe('Images the owner attached, at most 4'),
    sendNow: z
      .boolean()
      .default(false)
      .describe('Whether the session reads this at once, not after its step'),
    settings: messageSettingsSchema
      .optional()
      .describe('Model and effort to change to before this is delivered'),
  })
  .refine((line) => line.text.length > 0 || line.images.length > 0, {
    message: 'A message needs text or at least one image',
  })
  .describe('One owner message, never empty');

export type MessageLine = z.infer<typeof messageLineSchema>;

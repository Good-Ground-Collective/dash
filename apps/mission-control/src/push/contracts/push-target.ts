import { z } from 'zod';

import {
  apnsEnvironments,
  type ApnsEnvironment,
} from '#src/push/definitions/apns-environments/apns-environments.ts';

/** A stored browser subscription as delivery uses it. */
export interface WebPushTarget {
  kind: 'webpush';
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

/** A stored iPhone registration as delivery uses it. */
export interface ApnsPushTarget {
  kind: 'apns';
  id: string;
  apnsToken: string;
  environment: ApnsEnvironment;
}

/** A place a notification is delivered to. */
export type PushTarget = WebPushTarget | ApnsPushTarget;

/** Reads a recorded delivery target. A target recorded before APNs existed has no `kind` and is a Web Push subscription. */
export const pushTargetSchema = z.union([
  z.object({
    kind: z.literal('webpush').default('webpush'),
    id: z.string(),
    endpoint: z.string(),
    p256dh: z.string(),
    auth: z.string(),
  }),
  z.object({
    kind: z.literal('apns'),
    id: z.string(),
    apnsToken: z.string(),
    environment: z.enum(apnsEnvironments),
  }),
]);

export const pushTargetsSchema = z.array(pushTargetSchema);

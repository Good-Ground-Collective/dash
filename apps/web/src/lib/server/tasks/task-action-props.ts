import { z } from 'zod';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';

export const taskActionsPropsSchema = z.object({
  apiBaseUrl: missionControlBaseUrlSchema,
});

export type TaskActionsProps = z.input<typeof taskActionsPropsSchema>;

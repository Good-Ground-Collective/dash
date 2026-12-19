import { z } from 'zod';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';

export const objectiveNoteActionsPropsSchema = z.object({
  apiBaseUrl: missionControlBaseUrlSchema,
});

export type ObjectiveNoteActionsProps = z.input<
  typeof objectiveNoteActionsPropsSchema
>;

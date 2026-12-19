import { z } from 'zod';

/** The delete form: the id of the note the owner confirmed removing. */
export const objectiveNoteDeleteFormSchema = z.object({ noteId: z.uuid() });

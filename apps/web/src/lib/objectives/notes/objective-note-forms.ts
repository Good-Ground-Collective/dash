import { z } from 'zod';

/**
 * The edit form as the browser posts it: the note's id, and each field of its kind with the text it
 * now holds. A blank field is left as the note has it.
 */
export const objectiveNoteEditFormSchema = z
  .object({ noteId: z.uuid() })
  .catchall(z.string().trim())
  .transform(({ noteId, ...fields }) => ({
    noteId,
    changes: Object.fromEntries(
      Object.entries(fields).filter(([, value]) => value !== ''),
    ),
  }))
  .refine(({ changes }) => Object.keys(changes).length > 0);

/** The delete form: the id of the note the owner confirmed removing. */
export const objectiveNoteDeleteFormSchema = z.object({ noteId: z.uuid() });

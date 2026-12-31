import { z } from 'zod';

import { ContractDefinition } from '#src/contracts/contract-definition.js';

/** The longest `reason` and the longest single issue of a refusal, in characters. */
export const refusalTextLimit = 500;

/** The most issues a refusal lists. */
export const refusalIssueLimit = 50;

/** Why Mission Control refused a note. Shared by the refused-note record and the `remember` and `report_issue` outputs, so all carry the same limit. */
export const refusalReason = z
  .string()
  .max(refusalTextLimit)
  .describe('Why Mission Control refused the note.');

/** Every problem found in a refused note. Shared by the refused-note record and the `remember` and `report_issue` outputs. */
export const refusalIssues = z
  .array(z.string().max(refusalTextLimit))
  .max(refusalIssueLimit)
  .describe('Every problem found in the note.');

/**
 * The record of Mission Control's refusal of a note, kept at `notes/.<noteId>.refused.json` in
 * the session mailbox. Whoever writes the file writes this shape; readers such as the `remember`
 * tool check it with `validateRefusedNote`. Go code checks it against
 * `schemas/contracts/refused-note.v1.json`.
 */
export const refusedNote = new ContractDefinition({
  name: 'refused-note',
  version: '1.0',
  schema: z.object({
    noteId: z.uuid().describe('The id the refused note had.'),
    reason: refusalReason,
    issues: refusalIssues,
  }),
});

export type RefusedNote = z.infer<typeof refusedNote.schema>;

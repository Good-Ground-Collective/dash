import { z } from 'zod';

export const mailboxResultSchema = z.discriminatedUnion('outcome', [
  z.looseObject({ outcome: z.literal('created') }),
  z.looseObject({ outcome: z.literal('duplicate') }),
  z.looseObject({
    outcome: z.literal('invalid'),
    reason: z.string(),
    issues: z.array(z.object({ path: z.string(), message: z.string() })),
  }),
]);

/** What Mission Control did with one envelope in a batch. All three mean the file can be deleted. */
export type MailboxResult = z.output<typeof mailboxResultSchema>;

export const mailboxResultsSchema = z.object({
  results: z.array(mailboxResultSchema),
});

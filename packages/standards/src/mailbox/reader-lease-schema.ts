import { z } from 'zod';

/** The `readers.d/<reader>.json` file a mailbox reader keeps fresh while it reads session mailboxes. */
export const readerLeaseSchema = z.object({
  reader: z
    .string()
    .describe('The reader that holds the lease, such as `hooks-relay`.'),
  pid: z.int().describe("The reader's process ID."),
  renewedAt: z.iso
    .datetime()
    .describe('When the reader last wrote the lease, as an ISO UTC timestamp.'),
  expiresAt: z.iso
    .datetime()
    .describe(
      'The lease is fresh until this ISO UTC timestamp; a writer treats a later time as a reader being present.',
    ),
});

export type ReaderLease = z.infer<typeof readerLeaseSchema>;

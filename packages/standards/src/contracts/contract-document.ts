import { z } from 'zod';

/** What a contract describes: a JSON document, as read from a file or a message and not yet checked. */
export const contractDocumentSchema = z.json();

export type ContractDocument = z.infer<typeof contractDocumentSchema>;

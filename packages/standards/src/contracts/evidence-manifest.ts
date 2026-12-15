import { z } from 'zod';

import { ContractDefinition } from '#src/contracts/contract-definition.js';

export const evidenceKinds = ['image', 'video', 'text'] as const;

export const evidencePhases = ['before', 'after'] as const;

/** The manifest a capturing skill writes to `manifest.json` under a ticket's evidence directory. A consuming skill turns each item into an attachment. Readers ignore fields they don't know. */
export const evidenceManifest = new ContractDefinition({
  name: 'evidence-manifest',
  version: '1.0',
  schema: z.object({
    version: z.literal(1),
    ticket: z.string().describe('The tracker id the capture belongs to.'),
    instructions: z
      .array(z.string())
      .describe(
        'Absolute paths of the QA instruction sources that drove the take, nearest first.',
      ),
    capturedAt: z.iso
      .datetime()
      .describe('When the capture was taken, as an ISO 8601 timestamp in UTC.'),
    items: z
      .array(
        z.object({
          path: z.string().describe('Absolute path to the file.'),
          kind: z
            .enum(evidenceKinds)
            .describe('Derived from the file extension.'),
          phase: z
            .enum(evidencePhases)
            .describe('A capture with no before frame uses `after` alone.'),
          caption: z
            .string()
            .describe('One sentence a reviewer reads with the attachment.'),
        }),
      )
      .describe('One entry per captured file.'),
  }),
});

export type EvidenceManifest = z.infer<typeof evidenceManifest.schema>;
export type EvidenceItem = EvidenceManifest['items'][number];

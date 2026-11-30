import { z } from 'zod';

import { characterHueSchema } from '#src/auth/definitions/character-hues/character-hues.ts';
import {
  benchHarnessesPayloadSchema,
  benchInfoPayloadSchema,
  benchProcessesPayloadSchema,
} from '#src/benches/contracts/bench-report.ts';

export type BenchInfoPayload = z.infer<typeof benchInfoPayloadSchema>;
export type BenchProcessesPayload = z.infer<typeof benchProcessesPayloadSchema>;
export type BenchHarnessesPayload = z.infer<typeof benchHarnessesPayloadSchema>;

export const benchStateSchema = z.object({
  benchId: z.string().describe("The bench's id, as on its service account."),
  name: z.string(),
  hue: characterHueSchema,
  info: benchInfoPayloadSchema
    .nullable()
    .describe('What the bench last said it is. `null` until it reports.'),
  processes: benchProcessesPayloadSchema
    .nullable()
    .describe('How each watched process was doing at the last report.'),
  harnesses: benchHarnessesPayloadSchema
    .nullable()
    .describe('The harness versions the daemon last found.'),
  lastReportedAt: z.iso
    .datetime({ offset: true })
    .nullable()
    .describe(
      'When Mission Control last heard from the bench, whichever message it sent. `null` for a bench that has never reported.',
    ),
});

export type BenchState = z.infer<typeof benchStateSchema>;

export const benchStatesSchema = z.object({
  benches: z.array(benchStateSchema),
});

/** What one report changes. A report of one kind leaves the others as they were. */
export interface BenchStateChange {
  info?: BenchInfoPayload;
  processes?: BenchProcessesPayload;
  harnesses?: BenchHarnessesPayload;
}

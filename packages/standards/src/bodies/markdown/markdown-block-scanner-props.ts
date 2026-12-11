import { z } from 'zod';

export const fenceAwareMarkdownBlockScannerPropsSchema = z.object({
  headingLevel: z
    .number()
    .int()
    .min(1)
    .max(6)
    .describe('The heading level that starts a segment.'),
  detailsSummaries: z
    .array(z.instanceof(RegExp))
    .default([])
    .describe(
      'A `<details>` block whose summary matches one of these is its own segment. Any other `<details>` block stays inside the segment it appears in.',
    ),
});

export type FenceAwareMarkdownBlockScannerProps = z.input<
  typeof fenceAwareMarkdownBlockScannerPropsSchema
>;

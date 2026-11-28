import { z } from 'zod';

const strandedWorkflowLookupErrorPropsSchema = z.object({
  workflowId: z
    .string()
    .describe('The stranded workflow row that was looked up.'),
  workflowName: z
    .string()
    .describe('The function name that row was queued under.'),
  cause: z.unknown().describe('The error the registration lookup threw.'),
});

/** A stranded workflow row whose registration lookup failed in a way that is not "not registered here". */
export class StrandedWorkflowLookupError extends Error {
  override name = 'StrandedWorkflowLookupError';
  readonly workflowId: string;
  readonly workflowName: string;

  constructor(props: z.input<typeof strandedWorkflowLookupErrorPropsSchema>) {
    const parsed = strandedWorkflowLookupErrorPropsSchema.parse(props);
    super(
      `Registration lookup failed for stranded workflow ${parsed.workflowId} (${parsed.workflowName}): ${parsed.cause instanceof Error ? parsed.cause.message : 'non-error thrown'}`,
      { cause: parsed.cause },
    );
    this.workflowId = parsed.workflowId;
    this.workflowName = parsed.workflowName;
  }
}

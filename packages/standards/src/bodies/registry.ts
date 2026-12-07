import { bugReport } from '#src/bodies/bug-report.js';
import { layeredBody } from '#src/bodies/layered-body.js';
import { pullRequestBody } from '#src/bodies/pull-request-body.js';

/** Every body format with its current schema and version. The JSON Schema generator walks this list. */
export const bodyFormatRegistry = [
  layeredBody,
  bugReport,
  pullRequestBody,
] as const;

export type RegisteredBodyFormat = (typeof bodyFormatRegistry)[number];

import { z } from 'zod';

import { type BugReportDraft } from '#src/bodies/bug-report.js';
import { type LayeredBodyDraft } from '#src/bodies/layered-body.js';
import { type PullRequestBodyDraft } from '#src/bodies/pull-request-body.js';

/** The name of a body format, as in `BodyFormatDefinition.name`. */
export const bodyFormatNameSchema = z.enum([
  'layered-body',
  'bug-report',
  'pull-request-body',
]);

export type BodyFormatName = z.infer<typeof bodyFormatNameSchema>;

/** A body parsed as whichever format it was. `format` says which. */
export type ParsedBody =
  LayeredBodyDraft | BugReportDraft | PullRequestBodyDraft;

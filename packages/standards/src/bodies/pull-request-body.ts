import { z } from 'zod';

import { bodyBlockSchema } from '#src/bodies/body-block.js';
import { BodyFormatDefinition } from '#src/bodies/body-format-definition.js';

/** The kinds a block can have. `ticketLink` is the Ticket Link section; `extra` is any other level-2 section, such as one added on GitHub; `preamble` is whatever comes before the first heading. */
export const pullRequestBodyBlockKinds = [
  'preamble',
  'whatWasChanged',
  'whyWasItChanged',
  'otsMaterials',
  'ticketLink',
  'extra',
] as const;

/** Each What Was Changed bullet is short: one or two sentences. */
export const maxChangeLineLength = 256;

/** A longer list is a sign the pull request is doing too much. */
export const maxChangeLines = 5;

/** The body of a pull request, in the format flight-rules documents in `docs/pr-body-format.md`. Branches, reviewers, labels, type and scope are not body content. */
export const pullRequestBody = new BodyFormatDefinition({
  name: 'pull-request-body',
  version: '1.0',
  schema: z.object({
    format: z.literal('pull-request-body'),
    blocks: z
      .array(bodyBlockSchema(pullRequestBodyBlockKinds))
      .min(1)
      .describe(
        'Every byte of the body in order. Concatenating the `markdown` of each block reproduces the source exactly, so a body edited on GitHub still round-trips. The fields are derived from these blocks, which win when they disagree.',
      ),
    whatWasChanged: z
      .array(z.string().min(1).max(maxChangeLineLength))
      .min(1)
      .max(maxChangeLines)
      .describe('One bullet per change, without the leading `- `.'),
    whyWasItChanged: z.string().min(1).describe('The reason, trimmed.'),
    otsMaterials: z
      .string()
      .min(1)
      .optional()
      .describe('The text inside the OTS Materials details block, trimmed.'),
    ticket: z
      .object({
        id: z.string().min(1).optional(),
        url: z.url().optional(),
      })
      .optional()
      .describe('The Ticket Link section. Absent when the body has none.'),
  }),
});

export type PullRequestBody = z.infer<typeof pullRequestBody.schema>;

/** What the parser produces: a body whose What Was Changed may be empty or over budget and whose Why Was It Changed may be missing, because the source said so. Every `PullRequestBody` is one. */
export type PullRequestBodyDraft = Omit<
  PullRequestBody,
  'whatWasChanged' | 'whyWasItChanged'
> & {
  whatWasChanged: string[];
  whyWasItChanged?: string;
};

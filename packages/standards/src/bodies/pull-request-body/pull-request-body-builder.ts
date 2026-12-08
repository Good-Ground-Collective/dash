import { z } from 'zod';

import {
  type PullRequestBody,
  pullRequestBody,
} from '#src/bodies/pull-request-body.js';
import {
  type PullRequestBodySections,
  pullRequestBodySections,
  type TicketReading,
} from '#src/bodies/pull-request-body/pull-request-body-sections.js';

type Block = PullRequestBody['blocks'][number];

/** The fields a caller authors a pull request body from. Title parts, branches, reviewers and labels are not body content. The prose limits are the ones `pullRequestBody` states. */
export const pullRequestBodyFieldsSchema = pullRequestBody.schema
  .pick({ whatWasChanged: true, whyWasItChanged: true, otsMaterials: true })
  .extend({
    ticketId: z.string().min(1).optional(),
    ticketUrl: z.url().optional(),
  });

export type PullRequestBodyFields = z.input<typeof pullRequestBodyFieldsSchema>;

/** Builds the body that `renderPullRequestBody` turns into the markdown flight-rules renders for the same fields, byte for byte. */
export interface PullRequestBodyBuilder {
  build(fields: PullRequestBodyFields): PullRequestBody;
}

/** Lays the sections out in the order What, Why, OTS Materials, Ticket Link, one blank line between them and none after the last. It throws on fields that break the schema, rather than building part of a body. */
export class SectionPullRequestBodyBuilder implements PullRequestBodyBuilder {
  private readonly sections: PullRequestBodySections = pullRequestBodySections;

  build(fields: PullRequestBodyFields): PullRequestBody {
    const parsed = pullRequestBodyFieldsSchema.parse(fields);
    const ticket = this.ticketSection(parsed);
    const rendered: { kind: Block['kind']; heading: string; text: string }[] = [
      {
        kind: 'whatWasChanged',
        heading: 'What Was Changed',
        text: this.sections.changesSection(parsed.whatWasChanged),
      },
      {
        kind: 'whyWasItChanged',
        heading: 'Why Was It Changed',
        text: this.sections.whySection(parsed.whyWasItChanged),
      },
    ];

    if (parsed.otsMaterials !== undefined) {
      rendered.push({
        kind: 'otsMaterials',
        heading: 'OTS Materials',
        text: this.sections.otsMaterialsSection(parsed.otsMaterials),
      });
    }

    if (ticket !== undefined) {
      rendered.push({
        kind: 'ticketLink',
        heading: 'Ticket Link',
        text: ticket,
      });
    }

    const body: PullRequestBody = {
      format: 'pull-request-body',
      blocks: rendered.map(({ kind, heading, text }, index): Block => {
        const closing = index === rendered.length - 1 ? '' : '\n\n';

        return { kind, heading, markdown: `${text}${closing}` };
      }),
      whatWasChanged: parsed.whatWasChanged,
      whyWasItChanged: parsed.whyWasItChanged,
    };

    if (parsed.otsMaterials !== undefined) {
      body.otsMaterials = parsed.otsMaterials;
    }

    if (ticket !== undefined) body.ticket = this.ticketOf(parsed);

    return body;
  }

  private ticketSection(
    fields: z.output<typeof pullRequestBodyFieldsSchema>,
  ): string | undefined {
    return this.sections.ticketSection(this.ticketOf(fields));
  }

  private ticketOf(
    fields: z.output<typeof pullRequestBodyFieldsSchema>,
  ): TicketReading {
    const ticket: TicketReading = {};

    if (fields.ticketId !== undefined) ticket.id = fields.ticketId;
    if (fields.ticketUrl !== undefined) ticket.url = fields.ticketUrl;

    return ticket;
  }
}

export const pullRequestBodyBuilder: PullRequestBodyBuilder =
  new SectionPullRequestBodyBuilder();

/** Builds a pull request body from fields. Rendering it matches flight-rules' `DefaultPullRequestBuilder.build` byte for byte. */
export const buildPullRequestBody = pullRequestBodyBuilder.build.bind(
  pullRequestBodyBuilder,
);

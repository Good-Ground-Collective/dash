import { z } from 'zod';

import { type BugReportDraft } from '#src/bodies/bug-report.js';
import { parseBugReport } from '#src/bodies/bug-report/bug-report-parser.js';
import { type LayeredBodyDraft } from '#src/bodies/layered-body.js';
import { parseLayeredBody } from '#src/bodies/layered-body/layered-body-parser.js';
import {
  FenceAwareMarkdownBlocks,
  type MarkdownBlocks,
} from '#src/bodies/markdown-blocks.js';
import { type PullRequestBodyDraft } from '#src/bodies/pull-request-body.js';
import { parsePullRequestBody } from '#src/bodies/pull-request-body/pull-request-body-parser.js';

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

/** Picks a body format and parses with it. The format comes from the hint when it names one, then from the first level-2 heading, and otherwise it is a layered body. It never throws. */
export interface BodyParser {
  parse(markdown: string, hint?: BodyFormatName): ParsedBody;
}

/** Detects by heading only. Issue types and metadata kinds are tracker concepts, so a caller that knows them passes its answer in as the hint. */
export class HeadingSniffingBodyParser implements BodyParser {
  private readonly blocks: MarkdownBlocks = new FenceAwareMarkdownBlocks({
    headingLevel: 2,
  });

  parse(markdown: string, hint?: BodyFormatName): ParsedBody {
    switch (this.formatOf(markdown, hint)) {
      case 'bug-report':
        return parseBugReport(markdown);
      case 'pull-request-body':
        return parsePullRequestBody(markdown);
      case 'layered-body':
        return parseLayeredBody(markdown);
    }
  }

  /** The hint when it names a format, else the format the first level-2 heading outside code fences and `<details>` blocks leads with: `## Symptom` for a bug report, `## What Was Changed` for a pull request body. */
  formatOf(markdown: string, hint?: BodyFormatName): BodyFormatName {
    const hinted = bodyFormatNameSchema.safeParse(hint);

    if (hinted.success) return hinted.data;

    const first = this.blocks
      .scan(markdown)
      .find((segment) => segment.kind === 'heading');
    const heading = (first?.heading ?? '').toLowerCase();

    if (heading === 'symptom') return 'bug-report';
    if (heading === 'what was changed') return 'pull-request-body';

    return 'layered-body';
  }
}

export const bodyParser: BodyParser = new HeadingSniffingBodyParser();

/** Parses a body's markdown in the format the hint or the headings name. Rendering the result with that format's renderer gives the markdown back, byte for byte. */
export const parseBody = bodyParser.parse.bind(bodyParser);

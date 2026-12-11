import {
  type PullRequestBody,
  type PullRequestBodyDraft,
} from '#src/bodies/pull-request-body.js';
import {
  type PullRequestBodySectionCodec,
  pullRequestBodySectionCodec,
} from '#src/bodies/pull-request-body/pull-request-body-section-codec.js';
import {
  FenceAwareMarkdownBlockScanner,
  type MarkdownBlockScanner,
  type MarkdownSegment,
} from '#src/bodies/markdown/markdown-block-scanner.js';

type Block = PullRequestBody['blocks'][number];
type BlockKind = Block['kind'];

const headingKinds = new Map<string, BlockKind>([
  ['what was changed', 'whatWasChanged'],
  ['why was it changed', 'whyWasItChanged'],
  ['ots materials', 'otsMaterials'],
  ['ticket link', 'ticketLink'],
]);

const singletonKinds: BlockKind[] = [
  'whatWasChanged',
  'whyWasItChanged',
  'otsMaterials',
  'ticketLink',
];

/** Turns the markdown of a pull request body into blocks and the fields derived from them. It never throws: text that does not follow the format becomes `preamble` and `extra` blocks. */
export interface PullRequestBodyParser {
  parse(markdown: string): PullRequestBodyDraft;
}

/** Parses with the fence-aware line scanner, keeping every byte in the blocks. The `<details>` wrapper of OTS Materials stays inside its section, because a `<details>` block with no matching summary is never a block of its own. */
export class ScannerPullRequestBodyParser implements PullRequestBodyParser {
  private readonly sections: PullRequestBodySectionCodec =
    pullRequestBodySectionCodec;
  private readonly blocks: MarkdownBlockScanner =
    new FenceAwareMarkdownBlockScanner({
      headingLevel: 2,
    });

  parse(markdown: string): PullRequestBodyDraft {
    const seen = new Set<BlockKind>();
    const blocks = this.blocks.scan(markdown).map((segment): Block => {
      const kind = this.kindOf(segment, seen);

      seen.add(kind);

      const block: Block = { kind, markdown: segment.markdown };

      if (segment.heading !== undefined) block.heading = segment.heading;

      return block;
    });

    return this.withFields(blocks);
  }

  private kindOf(segment: MarkdownSegment, seen: Set<BlockKind>): BlockKind {
    const kind = this.candidateKind(segment);

    if (singletonKinds.includes(kind) && seen.has(kind)) return 'extra';

    return kind;
  }

  private candidateKind(segment: MarkdownSegment): BlockKind {
    if (segment.kind === 'preamble') return 'preamble';
    if (segment.kind !== 'heading') return 'extra';

    return headingKinds.get((segment.heading ?? '').toLowerCase()) ?? 'extra';
  }

  private withFields(blocks: Block[]): PullRequestBodyDraft {
    const find = (kind: BlockKind) =>
      blocks.find((candidate) => candidate.kind === kind);
    const what = find('whatWasChanged');
    const why = find('whyWasItChanged');
    const ots = find('otsMaterials');
    const ticket = find('ticketLink');

    const draft: PullRequestBodyDraft = {
      format: 'pull-request-body',
      blocks,
      whatWasChanged:
        what === undefined ? [] : this.sections.changes(what.markdown),
    };

    const whyText = why === undefined ? '' : this.sections.why(why.markdown);
    const otsText =
      ots === undefined ? '' : this.sections.otsMaterials(ots.markdown);
    const ticketReading =
      ticket === undefined ? undefined : this.sections.ticket(ticket.markdown);

    if (whyText !== '') draft.whyWasItChanged = whyText;
    if (otsText !== '') draft.otsMaterials = otsText;
    if (ticketReading !== undefined) draft.ticket = ticketReading;

    return draft;
  }
}

export const pullRequestBodyParser: PullRequestBodyParser =
  new ScannerPullRequestBodyParser();

/** Parses a pull request body's markdown. Rendering the result gives the same markdown back, byte for byte. */
export const parsePullRequestBody = pullRequestBodyParser.parse.bind(
  pullRequestBodyParser,
);

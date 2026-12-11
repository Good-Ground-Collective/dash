import {
  type LayeredBody,
  type LayeredBodyDraft,
  layeredBodyLevels,
} from '#src/bodies/layered-body.js';
import {
  type LayeredBodyViewReader,
  layeredBodyViewReader,
} from '#src/bodies/layered-body/layered-body-view-reader.js';
import {
  FenceAwareMarkdownBlockScanner,
  type MarkdownBlockScanner,
  type MarkdownSegment,
} from '#src/bodies/markdown/markdown-block-scanner.js';

type Block = LayeredBody['blocks'][number];
type BlockKind = Block['kind'];

const headingKinds = new Map<string, BlockKind>([
  ['problem statement', 'problemStatement'],
  ['solution', 'solution'],
  ['acceptance criteria', 'acceptanceCriteria'],
  ['high-level technical writeup', 'technicalWriteup'],
]);

const singletonKinds: BlockKind[] = [
  'problemStatement',
  'solution',
  'acceptanceCriteria',
  'technicalWriteup',
  'guidedWalkthrough',
  'metadata',
];

/** Turns the markdown of a tracker body into blocks and the views derived from them. It never throws: text that does not follow the format becomes `preamble` and `extra` blocks. */
export interface LayeredBodyParser {
  parse(markdown: string): LayeredBodyDraft;
}

/** Parses with the fence-aware line scanner, keeping every byte in the blocks. */
export class ScannerLayeredBodyParser implements LayeredBodyParser {
  private readonly views: LayeredBodyViewReader = layeredBodyViewReader;
  private readonly blocks: MarkdownBlockScanner =
    new FenceAwareMarkdownBlockScanner({
      headingLevel: 2,
      detailsSummaries: [/guided walkthrough/i, /llm context/i],
    });

  parse(markdown: string): LayeredBodyDraft {
    const seen = new Set<BlockKind>();
    const blocks = this.blocks.scan(markdown).map((segment): Block => {
      const kind = this.kindOf(segment, seen);

      seen.add(kind);

      const block: Block = { kind, markdown: segment.markdown };

      if (segment.heading !== undefined) block.heading = segment.heading;

      return block;
    });

    return this.withViews(blocks);
  }

  private kindOf(segment: MarkdownSegment, seen: Set<BlockKind>): BlockKind {
    const kind = this.candidateKind(segment);

    if (singletonKinds.includes(kind) && seen.has(kind)) return 'extra';

    return kind;
  }

  private candidateKind(segment: MarkdownSegment): BlockKind {
    if (segment.kind === 'preamble') return 'preamble';
    if (segment.kind === 'tail') return 'extra';

    const heading = (segment.heading ?? '').toLowerCase();

    if (segment.kind === 'details') {
      return /llm context/.test(heading) ? 'metadata' : 'guidedWalkthrough';
    }

    return headingKinds.get(heading) ?? 'extra';
  }

  private withViews(blocks: Block[]): LayeredBodyDraft {
    const sections: LayeredBodyDraft['sections'] = {};
    const sectionKeys = [
      'problemStatement',
      'solution',
      'acceptanceCriteria',
      'technicalWriteup',
      'guidedWalkthrough',
    ] as const;

    for (const key of sectionKeys) {
      const block = blocks.find((candidate) => candidate.kind === key);
      const text =
        block === undefined ? '' : this.views.sectionText(key, block.markdown);

      if (text !== '') sections[key] = text;
    }

    const criteria = blocks.find(
      (block) => block.kind === 'acceptanceCriteria',
    );
    const writeup = blocks.find((block) => block.kind === 'technicalWriteup');
    const metadataBlock = blocks.find((block) => block.kind === 'metadata');
    const metadata =
      metadataBlock === undefined
        ? undefined
        : this.views.metadata(metadataBlock.markdown);
    const value = metadata?.malformed === false ? metadata.value : undefined;
    const level = layeredBodyLevels.find(
      (candidate) => candidate === value?.size,
    );

    const draft: LayeredBodyDraft = {
      format: 'layered-body',
      blocks,
      sections,
      acceptanceCriteriaItems: (criteria === undefined
        ? []
        : this.views.criteria(criteria.markdown)
      ).map(({ text, done }) => ({ text, done })),
    };

    if (level !== undefined) draft.level = level;
    if (writeup !== undefined) {
      draft.technicalWriteup = this.views.writeup(writeup.markdown);
    }
    if (value !== undefined) draft.metadata = value;

    return draft;
  }
}

export const layeredBodyParser: LayeredBodyParser =
  new ScannerLayeredBodyParser();

/** Parses a body's markdown. Rendering the result gives the same markdown back, byte for byte. */
export const parseLayeredBody = layeredBodyParser.parse.bind(layeredBodyParser);

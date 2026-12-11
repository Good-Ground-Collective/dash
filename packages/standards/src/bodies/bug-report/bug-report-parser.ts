import { type BugReport, type BugReportDraft } from '#src/bodies/bug-report.js';
import { markdownChecklist } from '#src/bodies/markdown/markdown-checklist.js';
import { markdownDetails } from '#src/bodies/markdown/markdown-details.js';
import { markdownSections } from '#src/bodies/markdown/markdown-sections.js';
import { markdownMetadata } from '#src/bodies/markdown/markdown-metadata.js';
import {
  FenceAwareMarkdownBlockScanner,
  type MarkdownBlockScanner,
  type MarkdownSegment,
} from '#src/bodies/markdown/markdown-block-scanner.js';

type Block = BugReport['blocks'][number];
type BlockKind = Block['kind'];

const headingKinds = new Map<string, BlockKind>([
  ['symptom', 'symptom'],
  ['environment', 'environment'],
  ['steps to reproduce', 'stepsToReproduce'],
  ['expected vs actual', 'expectedVsActual'],
  ['root cause', 'rootCause'],
  ['fixed when', 'fixedWhen'],
  ['evidence', 'evidence'],
]);

const singletonKinds: BlockKind[] = [
  'symptom',
  'environment',
  'stepsToReproduce',
  'expectedVsActual',
  'rootCause',
  'fixedWhen',
  'evidence',
  'reproductionNotes',
  'metadata',
];

const sectionKeys = [
  'symptom',
  'environment',
  'stepsToReproduce',
  'expectedVsActual',
  'rootCause',
  'fixedWhen',
  'evidence',
  'reproductionNotes',
] as const;

/** Turns the markdown of a Bug ticket body into blocks and the views derived from them. It never throws: text that does not follow the format becomes `preamble` and `extra` blocks. */
export interface BugReportParser {
  parse(markdown: string): BugReportDraft;
}

/** Parses with the fence-aware line scanner, keeping every byte in the blocks. The Reproduction Notes block works like the Guided Walkthrough of a layered body: a `<details>` block matched by its summary. */
export class ScannerBugReportParser implements BugReportParser {
  private readonly blocks: MarkdownBlockScanner =
    new FenceAwareMarkdownBlockScanner({
      headingLevel: 2,
      detailsSummaries: [/reproduction notes/i, /llm context/i],
    });

  parse(markdown: string): BugReportDraft {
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
      return /llm context/.test(heading) ? 'metadata' : 'reproductionNotes';
    }

    return headingKinds.get(heading) ?? 'extra';
  }

  private withViews(blocks: Block[]): BugReportDraft {
    const sections: BugReportDraft['sections'] = {};

    for (const key of sectionKeys) {
      const block = blocks.find((candidate) => candidate.kind === key);
      const text =
        block === undefined ? '' : this.sectionText(key, block.markdown);

      if (text !== '') sections[key] = text;
    }

    const fixedWhen = blocks.find((block) => block.kind === 'fixedWhen');
    const metadataBlock = blocks.find((block) => block.kind === 'metadata');
    const metadata =
      metadataBlock === undefined
        ? undefined
        : markdownMetadata.metadata(metadataBlock.markdown);

    const draft: BugReportDraft = {
      format: 'bug-report',
      blocks,
      sections,
      fixedWhenItems: (fixedWhen === undefined
        ? []
        : markdownChecklist.criteria(fixedWhen.markdown)
      ).map(({ text, done }) => ({ text, done })),
    };

    if (metadata?.malformed === false) draft.metadata = metadata.value;

    return draft;
  }

  private sectionText(
    key: (typeof sectionKeys)[number],
    markdown: string,
  ): string {
    return key === 'reproductionNotes'
      ? markdownDetails.detailsText(markdown)
      : markdownSections.subsectionText(markdown);
  }
}

export const bugReportParser: BugReportParser = new ScannerBugReportParser();

/** Parses a Bug ticket body's markdown. Rendering the result gives the same markdown back, byte for byte. */
export const parseBugReport = bugReportParser.parse.bind(bugReportParser);

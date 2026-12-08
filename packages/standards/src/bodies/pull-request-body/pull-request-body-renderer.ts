import type { PullRequestBodyDraft } from '#src/bodies/pull-request-body.js';
import {
  type PullRequestBodySections,
  pullRequestBodySections,
} from '#src/bodies/pull-request-body/pull-request-body-sections.js';

type Block = PullRequestBodyDraft['blocks'][number];

/** Rendering an unedited parse returns the source byte for byte. Edits to `whatWasChanged`, `whyWasItChanged`, `otsMaterials` and `ticket` are written back; the blocks are the source. */
export interface PullRequestBodyRenderer {
  render(body: PullRequestBodyDraft): string;
}

/** Joins the blocks' own markdown. Where a field differs from what its block says, only that block is rewritten, keeping its heading line, line endings and closing blank lines. A field with no block of its own kind is ignored, so a body gains a section by gaining a block. */
export class FieldSyncingPullRequestBodyRenderer implements PullRequestBodyRenderer {
  private readonly sections: PullRequestBodySections = pullRequestBodySections;

  render(body: PullRequestBodyDraft): string {
    return body.blocks
      .map((block, index) => this.renderBlock(body, block, index))
      .join('');
  }

  private renderBlock(
    body: PullRequestBodyDraft,
    block: Block,
    index: number,
  ): string {
    const isFirstOfKind =
      body.blocks.findIndex((candidate) => candidate.kind === block.kind) ===
      index;

    if (!isFirstOfKind) return block.markdown;

    const section = this.editedSection(body, block);

    return section === undefined
      ? block.markdown
      : this.sections.withContent(block.markdown, section);
  }

  /** The section as the fields say it, when that differs from what the block says. */
  private editedSection(
    body: PullRequestBodyDraft,
    block: Block,
  ): string | undefined {
    const { markdown } = block;

    if (block.kind === 'whatWasChanged') {
      return this.sameList(body.whatWasChanged, this.sections.changes(markdown))
        ? undefined
        : this.sections.changesSection(body.whatWasChanged);
    }

    if (
      block.kind === 'whyWasItChanged' &&
      body.whyWasItChanged !== undefined &&
      body.whyWasItChanged !== this.sections.why(markdown)
    ) {
      return this.sections.whySection(body.whyWasItChanged);
    }

    if (
      block.kind === 'otsMaterials' &&
      body.otsMaterials !== undefined &&
      body.otsMaterials !== this.sections.otsMaterials(markdown)
    ) {
      return this.sections.otsMaterialsSection(body.otsMaterials);
    }

    if (block.kind === 'ticketLink' && body.ticket !== undefined) {
      const current = this.sections.ticket(markdown);

      return body.ticket.id === current?.id && body.ticket.url === current?.url
        ? undefined
        : this.sections.ticketSection(body.ticket);
    }

    return undefined;
  }

  private sameList(left: string[], right: string[]): boolean {
    return (
      left.length === right.length &&
      left.every((item, index) => item === right[index])
    );
  }
}

export const pullRequestBodyRenderer: PullRequestBodyRenderer =
  new FieldSyncingPullRequestBodyRenderer();

/** Renders a body to markdown. `renderPullRequestBody(parsePullRequestBody(x))` is `x`. */
export const renderPullRequestBody = pullRequestBodyRenderer.render.bind(
  pullRequestBodyRenderer,
);

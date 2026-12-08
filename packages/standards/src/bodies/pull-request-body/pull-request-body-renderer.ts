import type { PullRequestBodyDraft } from '#src/bodies/pull-request-body.js';
import {
  type PullRequestBodyBlockEditor,
  pullRequestBodyBlockEditor,
} from '#src/bodies/pull-request-body/pull-request-body-block-editor.js';
import {
  type ChangeItem,
  type PullRequestBodySectionCodec,
  pullRequestBodySectionCodec,
} from '#src/bodies/pull-request-body/pull-request-body-section-codec.js';

type Block = PullRequestBodyDraft['blocks'][number];

/** Rendering an unedited parse returns the source byte for byte. Edits to `whatWasChanged`, `whyWasItChanged`, `otsMaterials` and `ticket` are written back; the blocks are the source. */
export interface PullRequestBodyRenderer {
  render(body: PullRequestBodyDraft): string;
}

/** Joins the blocks' own markdown. Where a field differs from what its block says, only that block is edited, and only the lines the field models: see `PullRequestBodyBlockEditor`. Fields are compared without their surrounding whitespace, which the format does not keep, so a body built from padded fields renders as built. A field with no block of its own kind is ignored, so a body gains a section by gaining a block. */
export class FieldSyncingPullRequestBodyRenderer implements PullRequestBodyRenderer {
  private readonly codec: PullRequestBodySectionCodec =
    pullRequestBodySectionCodec;
  private readonly editor: PullRequestBodyBlockEditor =
    pullRequestBodyBlockEditor;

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

    return isFirstOfKind ? this.edited(body, block) : block.markdown;
  }

  /** The block's markdown with the field written back when it differs from what the block says. */
  private edited(body: PullRequestBodyDraft, block: Block): string {
    const { markdown } = block;

    if (block.kind === 'whatWasChanged') {
      return this.sameList(
        body.whatWasChanged,
        this.codec.changeItems(markdown),
      )
        ? markdown
        : this.editor.editChanges(markdown, body.whatWasChanged);
    }

    const { whyWasItChanged, otsMaterials, ticket } = body;

    if (
      block.kind === 'whyWasItChanged' &&
      whyWasItChanged !== undefined &&
      whyWasItChanged.trim() !== this.codec.why(markdown)
    ) {
      return this.editor.editWhy(markdown, whyWasItChanged);
    }

    if (
      block.kind === 'otsMaterials' &&
      otsMaterials !== undefined &&
      otsMaterials.trim() !== this.codec.otsMaterials(markdown)
    ) {
      return this.editor.editOtsMaterials(markdown, otsMaterials);
    }

    if (block.kind === 'ticketLink' && ticket !== undefined) {
      const current = this.codec.ticket(markdown);

      return ticket.id?.trim() === current?.id && ticket.url === current?.url
        ? markdown
        : this.editor.editTicket(markdown, ticket);
    }

    return markdown;
  }

  /** A field is unedited when it is its item's words or its item's full source text, so a multi-line field built into a bullet and its continuation lines is not rewritten. */
  private sameList(left: string[], right: ChangeItem[]): boolean {
    return (
      left.length === right.length &&
      left.every((field, index) => {
        const text = field.trim();

        return text === right[index]?.text || text === right[index]?.source;
      })
    );
  }
}

export const pullRequestBodyRenderer: PullRequestBodyRenderer =
  new FieldSyncingPullRequestBodyRenderer();

/** Renders a body to markdown. `renderPullRequestBody(parsePullRequestBody(x))` is `x`. */
export const renderPullRequestBody = pullRequestBodyRenderer.render.bind(
  pullRequestBodyRenderer,
);

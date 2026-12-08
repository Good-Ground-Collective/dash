import { acceptanceCriteriaBlockEditor } from '#src/bodies/block-editors/acceptance-criteria-block-editor.js';
import type { LayeredBodyDraft } from '#src/bodies/layered-body.js';
import { metadataBlockEditor } from '#src/bodies/block-editors/metadata-block-editor.js';
import { technicalWriteupBlockEditor } from '#src/bodies/block-editors/technical-writeup-block-editor.js';

type Block = LayeredBodyDraft['blocks'][number];

/** Rendering an unedited parse returns the source byte for byte. Only edits to `metadata`, `technicalWriteup` and `acceptanceCriteriaItems` are written back; the blocks are the source, so `sections` and `level` are never rendered. */
export interface LayeredBodyRenderer {
  render(body: LayeredBodyDraft): string;
}

/** Joins the blocks' own markdown. Where a typed view differs from what its block says, only that block is edited, so a body that was only parsed renders to exactly its source. */
export class ViewSyncingLayeredBodyRenderer implements LayeredBodyRenderer {
  render(body: LayeredBodyDraft): string {
    return body.blocks
      .map((block, index) => this.renderBlock(body, block, index))
      .join('');
  }

  private renderBlock(
    body: LayeredBodyDraft,
    block: Block,
    index: number,
  ): string {
    const isFirstOfKind =
      body.blocks.findIndex((candidate) => candidate.kind === block.kind) ===
      index;

    if (!isFirstOfKind) return block.markdown;

    if (block.kind === 'acceptanceCriteria') {
      return acceptanceCriteriaBlockEditor.edit(
        block.markdown,
        body.acceptanceCriteriaItems,
      );
    }

    if (
      block.kind === 'technicalWriteup' &&
      body.technicalWriteup !== undefined
    ) {
      return technicalWriteupBlockEditor.edit(
        block.markdown,
        body.technicalWriteup,
      );
    }

    if (block.kind === 'metadata' && body.metadata !== undefined) {
      return metadataBlockEditor.edit(block.markdown, body.metadata);
    }

    return block.markdown;
  }
}

export const layeredBodyRenderer: LayeredBodyRenderer =
  new ViewSyncingLayeredBodyRenderer();

/** Renders a body to markdown. `renderLayeredBody(parseLayeredBody(x))` is `x`. */
export const renderLayeredBody =
  layeredBodyRenderer.render.bind(layeredBodyRenderer);

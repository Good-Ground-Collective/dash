import { acceptanceCriteriaBlockEditor } from '#src/bodies/block-editors/acceptance-criteria-block-editor.js';
import { metadataBlockEditor } from '#src/bodies/block-editors/metadata-block-editor.js';
import type { BugReportDraft } from '#src/bodies/bug-report.js';

type Block = BugReportDraft['blocks'][number];

/** Rendering an unedited parse returns the source byte for byte. Only edits to `metadata` and `fixedWhenItems` are written back; the blocks are the source, so `sections` is never rendered. */
export interface BugReportRenderer {
  render(body: BugReportDraft): string;
}

/** Joins the blocks' own markdown. Where a typed view differs from what its block says, only that block is edited. */
export class ViewSyncingBugReportRenderer implements BugReportRenderer {
  render(body: BugReportDraft): string {
    return body.blocks
      .map((block, index) => this.renderBlock(body, block, index))
      .join('');
  }

  private renderBlock(
    body: BugReportDraft,
    block: Block,
    index: number,
  ): string {
    const isFirstOfKind =
      body.blocks.findIndex((candidate) => candidate.kind === block.kind) ===
      index;

    if (!isFirstOfKind) return block.markdown;

    if (block.kind === 'fixedWhen') {
      return acceptanceCriteriaBlockEditor.edit(
        block.markdown,
        body.fixedWhenItems,
      );
    }

    if (block.kind === 'metadata' && body.metadata !== undefined) {
      return metadataBlockEditor.edit(block.markdown, body.metadata);
    }

    return block.markdown;
  }
}

export const bugReportRenderer: BugReportRenderer =
  new ViewSyncingBugReportRenderer();

/** Renders a body to markdown. `renderBugReport(parseBugReport(x))` is `x`. */
export const renderBugReport = bugReportRenderer.render.bind(bugReportRenderer);

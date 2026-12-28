import type { ArtifactRenders } from '#src/artifacts/repositories/artifact-renders/artifact-renders.ts';
import type { PendingArtifact } from '#src/questions/services/question-artifact-gate/__tests__/support/artifact-gate-world.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

/** The origin the gate tests serve thumbnails from, and the hash each variant's thumbnail is recorded under. */
export class GateThumbnails {
  static readonly ORIGIN = 'https://artifacts.test';

  static url(variantKey: string, width: 'compact' | 'wide'): string {
    return `${GateThumbnails.ORIGIN}/t/${GateThumbnails.hash(variantKey, width)}.png`;
  }

  static hash(variantKey: string, width: 'compact' | 'wide'): string {
    return (variantKey + (width === 'compact' ? 'c' : 'w')).repeat(32);
  }

  /** Records a finished render of the version's variants `a` and `b` at both widths, each with its thumbnail, as a renderer's results leave them. */
  static async finish(props: {
    renders: ArtifactRenders;
    pending: PendingArtifact;
  }): Promise<void> {
    for (const variantKey of ['a', 'b']) {
      for (const width of ['compact', 'wide'] as const) {
        await props.renders.recordRendered({
          workspaceId: foundingWorkspaceId,
          versionId: props.pending.versionId,
          variantKey,
          width,
          overflowPx: 0,
          thumbnailSha256: GateThumbnails.hash(variantKey, width),
        });
      }
    }
  }
}

import type {
  ArtifactRenderTarget,
  ArtifactWidth,
} from '#src/artifacts/contracts/artifact-records.ts';
import { ArtifactFixtures } from '#src/artifacts/__tests__/support/artifact-world.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

/** Renders of version 1 as the render tests ask for them, and the times they claim them at. */
export class RenderFixtures {
  static readonly NOON = new Date('2026-12-05T12:00:00.000Z');
  static readonly MAX_ATTEMPTS = 3;

  /** The variant at the width for version 1. */
  static target(
    variantKey: string,
    width: ArtifactWidth = 'compact',
  ): ArtifactRenderTarget {
    return {
      versionId: ArtifactFixtures.envelope(1),
      variantKey,
      width,
    };
  }

  /** `target` as the caller taking in its version asks for it to be drawn. */
  static asked(variantKey: string, width: ArtifactWidth = 'compact') {
    return {
      workspaceId: foundingWorkspaceId,
      ...RenderFixtures.target(variantKey, width),
    };
  }

  /** `minutes` after noon. */
  static later(minutes: number): Date {
    return new Date(RenderFixtures.NOON.getTime() + minutes * 60_000);
  }
}

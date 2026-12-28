import { beforeEach, describe, expect, it } from 'vitest';

import {
  ArtifactFixtures,
  type ArtifactWorld,
} from '#src/artifacts/__tests__/support/artifact-world.ts';
import { RenderFixtures } from '#src/artifacts/__tests__/support/render-fixtures.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const { envelope, version } = ArtifactFixtures;

const measured = { overflowPx: 0, thumbnailSha256: null };

/** Finding the pending versions whose renders have all ended. Run in the same scope as `ArtifactRenderCases`, whose setup records version 1, an HTML version. */
export class ArtifactRenderSettlementCases {
  static define(world: () => ArtifactWorld): void {
    describe('versions with ended renders', () => {
      ArtifactRenderSettlementCases.cases(world);
    });
  }

  private static cases(world: () => ArtifactWorld): void {
    beforeEach(async () => {
      await world().renders.queue(RenderFixtures.asked('a'));
    });
    ArtifactRenderSettlementCases.states(world);
    ArtifactRenderSettlementCases.kinds(world);
  }

  private static states(world: () => ArtifactWorld): void {
    it('finds nothing while a render is pending', async () => {
      expect(
        await world().renders.versionsWithEndedRenders({ limit: 10 }),
      ).toEqual([]);
    });
    it('finds a pending version once its renders have ended, however they ended', async () => {
      await world().renders.fail({
        ...RenderFixtures.target('a'),
        failure: 'It threw.',
      });

      expect(
        await world().renders.versionsWithEndedRenders({ limit: 10 }),
      ).toEqual([envelope(1)]);
    });
    it('finds nothing while any one render is still pending', async () => {
      await world().renders.queue(RenderFixtures.asked('a', 'wide'));
      await world().renders.complete({
        ...RenderFixtures.target('a'),
        ...measured,
      });

      expect(
        await world().renders.versionsWithEndedRenders({ limit: 10 }),
      ).toEqual([]);
    });
    it('leaves out a version that has settled', async () => {
      await world().renders.complete({
        ...RenderFixtures.target('a'),
        ...measured,
      });
      await world().artifacts.markAccepted({ versionId: envelope(1) });

      expect(
        await world().renders.versionsWithEndedRenders({ limit: 10 }),
      ).toEqual([]);
    });
  }

  private static kinds(world: () => ArtifactWorld): void {
    it('leaves out a kind no browser draws', async () => {
      await world().artifacts.recordVersion(
        version(envelope(2), {
          artifactId: ArtifactFixtures.OTHER_ARTIFACT_ID,
          kind: 'image',
        }),
      );
      await world().renders.recordRendered({
        workspaceId: foundingWorkspaceId,
        versionId: envelope(2),
        variantKey: 'a',
        width: 'compact',
        ...measured,
      });

      expect(
        await world().renders.versionsWithEndedRenders({ limit: 10 }),
      ).toEqual([]);
    });
    it('finds a document version once its renders have ended', async () => {
      await world().artifacts.recordVersion(
        version(envelope(2), {
          artifactId: ArtifactFixtures.OTHER_ARTIFACT_ID,
          kind: 'document',
        }),
      );
      await world().renders.recordRendered({
        workspaceId: foundingWorkspaceId,
        versionId: envelope(2),
        variantKey: 'a',
        width: 'compact',
        ...measured,
      });

      expect(
        await world().renders.versionsWithEndedRenders({ limit: 10 }),
      ).toEqual([envelope(2)]);
    });
    it('answers at most the limit, oldest first', async () => {
      await world().artifacts.recordVersion(
        version(envelope(2), {
          artifactId: ArtifactFixtures.OTHER_ARTIFACT_ID,
        }),
      );
      await world().renders.queue({
        ...RenderFixtures.asked('a'),
        versionId: envelope(2),
      });
      for (const versionId of [envelope(1), envelope(2)]) {
        await world().renders.complete({
          versionId,
          variantKey: 'a',
          width: 'compact',
          ...measured,
        });
      }

      expect(
        await world().renders.versionsWithEndedRenders({ limit: 1 }),
      ).toEqual([envelope(1)]);
    });
  }
}

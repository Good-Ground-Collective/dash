import sharp from 'sharp';
import { z } from 'zod';

import type { NeedsYouItem } from '#src/agents/contracts/needs-you-item.ts';
import type { LiveEvent } from '#src/live/contracts/live-event.ts';
import {
  ArtifactMailboxFixtures,
  type VariantContent,
} from '#src/questions/__tests__/support/artifacts/artifact-mailbox-fixtures.ts';
import type { ArtifactScenario } from '#src/questions/__tests__/support/artifacts/artifact-scenario.ts';
import type { QuestionsHarness } from '#src/questions/__tests__/support/questions-harness.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const ownerArtifactCardsPropsSchema = z.object({
  served: z.custom<QuestionsHarness>(),
  scenario: z.custom<ArtifactScenario>(),
});

/** Artifacts made for the owner, and the quiet Needs you cards they open, in a running `QuestionsHarness`. */
export class OwnerArtifactCards {
  private readonly served: QuestionsHarness;
  private readonly scenario: ArtifactScenario;

  constructor(props: z.input<typeof ownerArtifactCardsPropsSchema>) {
    const parsed = ownerArtifactCardsPropsSchema.parse(props);
    this.served = parsed.served;
    this.scenario = parsed.scenario;
  }

  /** Uploads `contents` and answers an `agent.artifact` of them made for the owner. */
  async artifact(
    contents: VariantContent[] = ArtifactMailboxFixtures.pair(),
    kind: 'html' | 'image' = 'html',
  ) {
    await this.scenario.requests.uploadAll(contents);
    return ArtifactMailboxFixtures.artifact({
      contents,
      kind,
      audience: 'owner',
    });
  }

  /** Uploads a pair of pages and answers an `agent.artifact` of them that names no audience. */
  async artifactWithoutAudience() {
    const contents = ArtifactMailboxFixtures.pair();
    await this.scenario.requests.uploadAll(contents);
    return ArtifactMailboxFixtures.artifact({ contents });
  }

  /** Every item open for the owner, of any kind. */
  openItems(): Promise<NeedsYouItem[]> {
    return this.served.needsYouItems.listOpen({
      workspaceId: foundingWorkspaceId,
      userId: this.served.ownerId(),
    });
  }

  /** The kinds of the items open for the owner. */
  async openKinds(): Promise<string[]> {
    return (await this.openItems()).map(({ kind }) => kind);
  }

  /** The types of the events about artifact cards the owner was told, in order. */
  eventTypes(): string[] {
    return this.served.published
      .filter(
        ({ data }) =>
          z.object({ kind: z.literal('artifact_to_look_at') }).safeParse(data)
            .success,
      )
      .map(({ type }: LiveEvent) => type);
  }

  /** A small PNG as the only variant of an image artifact. */
  static async image(): Promise<VariantContent> {
    return {
      key: 'a',
      bytes: await sharp({
        create: { width: 8, height: 8, channels: 3, background: '#336699' },
      })
        .png()
        .toBuffer(),
      mediaType: 'image/png',
    };
  }
}

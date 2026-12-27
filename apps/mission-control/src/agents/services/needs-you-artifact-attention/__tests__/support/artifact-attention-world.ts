import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { InMemoryArtifactCardItems } from '#src/agents/repositories/needs-you-items/__tests__/support/in-memory-artifact-card-items.ts';
import { PublishingNeedsYouArtifactAttention } from '#src/agents/services/needs-you-artifact-attention/needs-you-artifact-attention.ts';
import { ArtifactRecordFixtures } from '#src/artifacts/__tests__/support/records/artifact-record-fixtures.ts';
import type { ArtifactAudience } from '#src/artifacts/definitions/artifact-audiences/artifact-audiences.ts';
import type { ArtifactVersionStatus } from '#src/artifacts/definitions/artifact-version-statuses/artifact-version-statuses.ts';
import type { Artifacts } from '#src/artifacts/repositories/artifacts/artifacts.ts';
import type { ServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import type { NeedsYouItem } from '#src/agents/contracts/needs-you-item.ts';
import type { LiveEvent } from '#src/live/contracts/live-event.ts';
import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';

export const ownerId = '5d6b5b1c-0000-4c1a-9a51-2f1f6a3c0001';
export const strangerId = '5d6b5b1c-0000-4c1a-9a51-2f1f6a3c0002';
export const benchPrincipalId = '5d6b5b1c-0000-4c1a-9a51-2f1f6a3c00b1';
export const artifactId = '5d6b5b1c-0000-4c1a-9a51-2f1f6a3c00a1';

/** Which questions the artifact is attached to, which a test changes while the attention works. */
class AttachedQuestions implements Pick<Artifacts, 'questionIdsOf'> {
  private readonly attached: string[] = [];
  private lateQuestionId: string | null = null;
  private reads = 0;

  attach(questionId: string): void {
    this.attached.push(questionId);
  }

  /** Attaches the question as the attention reads the artifact's questions the second time from now, which is after it wrote the card, as a question being linked in the meantime does. */
  attachDuringSecondRead(questionId: string): void {
    this.lateQuestionId = questionId;
    this.reads = 0;
  }

  async questionIdsOf(): Promise<string[]> {
    this.reads += 1;
    if (this.reads === 2 && this.lateQuestionId !== null) {
      this.attach(this.lateQuestionId);
    }
    return [...this.attached];
  }
}

/** The bench account that made the artifact, owned by `ownerId`. */
class OwnedBenchPrincipals implements Pick<ServicePrincipalRepository, 'find'> {
  async find(props: { id: string }) {
    return props.id === benchPrincipalId
      ? {
          id: benchPrincipalId,
          email: `svc-${benchPrincipalId}@service.invalid`,
          name: 'Studio Mac',
          ownerUserId: ownerId,
          workspaceId: foundingWorkspaceId,
          benchId: 'studio-mac',
          agentName: null,
          description: 'A synthetic bench',
          hue: 'blue' as const,
          scopes: [],
          createdAt: new Date().toISOString(),
          personal: false,
        }
      : null;
  }
}

/** The attention over in-memory cards, with the live events it published. */
export class ArtifactAttentionWorld {
  readonly items: NeedsYouItem[] = [];
  readonly cards = new InMemoryArtifactCardItems({ items: this.items });
  readonly questions = new AttachedQuestions();
  readonly published: LiveEvent[] = [];
  readonly attention: PublishingNeedsYouArtifactAttention;

  constructor() {
    const liveEvents = new InProcessLiveEvents();
    liveEvents.subscribe((event) => this.published.push(event));
    this.attention = new PublishingNeedsYouArtifactAttention({
      cards: this.cards,
      artifacts: this.questions,
      principals: new OwnedBenchPrincipals(),
      liveEvents,
    });
  }

  /** The cards still open for the person. */
  async listFor(userId: string): Promise<NeedsYouItem[]> {
    return this.items.filter(
      (item) =>
        item.resolvedAt === null && this.cards.isFor({ id: item.id, userId }),
    );
  }

  /** Tells the attention that a version of the artifact settled. */
  async settle(
    props: {
      audience?: ArtifactAudience;
      status?: ArtifactVersionStatus;
      version?: number;
      redelivery?: boolean;
      principalId?: string;
    } = {},
  ): Promise<void> {
    await this.attention.settled({
      principalId: props.principalId ?? benchPrincipalId,
      artifact: ArtifactRecordFixtures.artifact({
        id: artifactId,
        principalId: benchPrincipalId,
      }),
      version: ArtifactRecordFixtures.version({ artifactId, ...props }),
      redelivery: props.redelivery ?? false,
    });
  }
}

import { randomUUID } from 'node:crypto';

import { z } from 'zod';

import { PublishingNeedsYouArtifactAttention } from '#src/agents/services/needs-you-artifact-attention/needs-you-artifact-attention.ts';
import type { NeedsYouItemArtifactCards } from '#src/agents/repositories/needs-you-item-artifact-cards/needs-you-item-artifact-cards.ts';
import { DrizzleNeedsYouItemArtifactCards } from '#src/agents/repositories/needs-you-item-artifact-cards/needs-you-item-artifact-cards.ts';
import { InMemoryAgentRecords } from '#src/agents/__tests__/support/in-memory-agent-records.ts';
import { InMemoryNeedsYouItems } from '#src/agents/__tests__/support/in-memory-needs-you-items.ts';
import { bench } from '#src/agents/__tests__/support/agent-heartbeat-fixtures.ts';
import { InMemoryArtifactWorld } from '#src/artifacts/__tests__/support/in-memory-artifact-world.ts';
import type { ArtifactAudience } from '#src/artifacts/definitions/artifact-audiences/artifact-audiences.ts';
import { FanOutArtifactVerdicts } from '#src/artifacts/services/artifact-verdicts/fan-out-artifact-verdicts.ts';
import type {
  ArtifactKind,
  ArtifactRecord,
} from '#src/artifacts/contracts/artifact-records.ts';
import {
  type ArtifactComments,
  DrizzleArtifactComments,
} from '#src/artifacts/repositories/artifact-comments/artifact-comments.ts';
import {
  type ArtifactRenders,
  DrizzleArtifactRenders,
} from '#src/artifacts/repositories/artifact-renders/artifact-renders.ts';
import type { Artifacts } from '#src/artifacts/repositories/artifacts/artifacts.ts';
import { DrizzleArtifacts } from '#src/artifacts/repositories/artifacts/artifacts.ts';
import { ServiceAccountHarness } from '#src/auth/__tests__/support/service-account-harness.ts';
import { DrizzleServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import { DrizzleNeedsYouItemRepository } from '#src/agents/repositories/needs-you-items/needs-you-item-repository.ts';
import type { NeedsYouItemRepository } from '#src/agents/repositories/needs-you-items/needs-you-item-repository.ts';
import type { LiveEvent } from '#src/live/contracts/live-event.ts';
import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';
import { questionIds } from '#src/questions/__tests__/support/agent-question-fixtures.ts';
import { AgentQuestionIntakeWorld } from '#src/questions/__tests__/support/agent-question-intake-world.ts';
import type { AgentQuestionsDatabase } from '#src/questions/__tests__/support/agent-questions-database.ts';
import { GateArtifactVersions } from '#src/questions/services/question-artifact-gate/__tests__/support/gate-artifact-versions.ts';
import { GateThumbnails } from '#src/questions/services/question-artifact-gate/__tests__/support/gate-thumbnails.ts';
import { ArtifactMailboxFixtures } from '#src/questions/__tests__/support/artifacts/artifact-mailbox-fixtures.ts';
import { InMemoryAgentQuestionIntake } from '#src/questions/__tests__/support/in-memory-agent-question-intake.ts';
import { InMemoryAgentQuestions } from '#src/questions/__tests__/support/in-memory-agent-questions.ts';
import type { AgentQuestionIntakeRepository } from '#src/questions/repositories/agent-question-intake/agent-question-intake-repository.ts';
import type { AgentQuestionRepository } from '#src/questions/repositories/agent-questions/agent-question-repository.ts';
import { LiveQuestionAnnouncements } from '#src/questions/services/question-announcements/question-announcements.ts';
import { PublishingQuestionArtifactGate } from '#src/questions/services/question-artifact-gate/question-artifact-gate.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const held = { workspaceId: foundingWorkspaceId, hold: true };
const artifactGateWorldPropsSchema = z.object({
  principalId: z.uuid(),
  questions: z.custom<AgentQuestionRepository>(),
  intake: z.custom<AgentQuestionIntakeRepository>(),
  items: z.custom<NeedsYouItemRepository>(),
  artifacts: z.custom<Artifacts>(),
  cards: z.custom<NeedsYouItemArtifactCards>(),
  renders: z.custom<ArtifactRenders>(),
  comments: z.custom<Pick<ArtifactComments, 'openCounts'>>(),
  liveEvents: z.custom<InProcessLiveEvents>(),
  principals:
    z.custom<
      ConstructorParameters<typeof LiveQuestionAnnouncements>[0]['principals']
    >(),
});

/** An artifact version recorded and still waiting to be checked. */
export interface PendingArtifact {
  artifactId: string;
  versionId: string;
}

/** The question gate over one set of repositories, with the live events it published. */
export class ArtifactGateWorld {
  readonly principalId: string;
  readonly questions: AgentQuestionRepository;
  readonly items: NeedsYouItemRepository;
  readonly artifacts: Artifacts;
  readonly renders: ArtifactRenders;
  readonly published: LiveEvent[] = [];
  readonly gate: PublishingQuestionArtifactGate;
  readonly attention: PublishingNeedsYouArtifactAttention;
  readonly intake: AgentQuestionIntakeRepository;
  private readonly verdicts: FanOutArtifactVerdicts;

  private constructor(props: z.input<typeof artifactGateWorldPropsSchema>) {
    const parsed = artifactGateWorldPropsSchema.parse(props);
    this.principalId = parsed.principalId;
    this.questions = parsed.questions;
    this.items = parsed.items;
    this.artifacts = parsed.artifacts;
    this.renders = parsed.renders;
    this.intake = parsed.intake;
    parsed.liveEvents.subscribe((event) => this.published.push(event));
    this.attention = new PublishingNeedsYouArtifactAttention({
      cards: parsed.cards,
      artifacts: parsed.artifacts,
      principals: parsed.principals,
      liveEvents: parsed.liveEvents,
    });
    this.gate = new PublishingQuestionArtifactGate({
      cards: this.attention,
      artifacts: parsed.artifacts,
      questions: parsed.questions,
      intake: parsed.intake,
      items: parsed.items,
      principals: parsed.principals,
      announcements: new LiveQuestionAnnouncements({
        liveEvents: parsed.liveEvents,
        principals: parsed.principals,
        questions: parsed.questions,
        artifacts: parsed.artifacts,
        comments: parsed.comments,
        thumbnailOrigin: GateThumbnails.ORIGIN,
      }),
    });
    this.verdicts = new FanOutArtifactVerdicts({
      listeners: [this.gate, this.attention],
    });
  }

  /** Records a version of a new artifact, with variants `a` and `b`, that has not been checked. */
  async pending(
    props: { title?: string; audience?: ArtifactAudience } = {},
  ): Promise<PendingArtifact> {
    return this.record({ artifactId: randomUUID(), version: 1, ...props });
  }

  /** Records the next version of the artifact, titled and of a kind of its own, that has not been checked. */
  async revise(
    previous: PendingArtifact,
    props: { title: string; kind: ArtifactKind; audience?: ArtifactAudience },
  ): Promise<PendingArtifact> {
    const latest = await this.artifacts.latest({
      artifactId: previous.artifactId,
    });
    return this.record({
      artifactId: previous.artifactId,
      version: (latest?.version ?? 0) + 1,
      ...props,
    });
  }

  /** Takes in two questions about one unlinked artifact that both passed the check before either was tied to it, as when their requests race, then ties and reconsiders each in turn. Answers the question ids, first and second. */
  async race(pending: PendingArtifact): Promise<[string, string]> {
    const { principalId } = this;
    const messages = [pending, pending].map(({ artifactId }) =>
      ArtifactMailboxFixtures.question({ artifactIds: [artifactId] }),
    );
    for (const message of messages) {
      const checked = await this.gate.check({ principalId, message });
      if (checked.kind !== 'checked') {
        throw new TypeError(`The question was not checked: ${checked.kind}`);
      }
      await this.intake.intake({ ...held, principalId, message });
    }
    for (const message of messages) {
      await this.gate.attach({ principalId, questionId: message.id, message });
      await this.gate.reconsider({
        principalId,
        questionId: message.id,
        verdict: null,
      });
    }
    return z.tuple([z.uuid(), z.uuid()]).parse(messages.map(({ id }) => id));
  }

  /** Takes in a question about `artifacts` as the mailbox does while any of them is unchecked, and answers its id. */
  async hold(artifacts: PendingArtifact[]): Promise<string> {
    const [first, second] = artifacts;
    const artifactIds = artifacts.map(({ artifactId }) => artifactId);
    const message = ArtifactMailboxFixtures.question(
      first === undefined || second === undefined
        ? { artifactIds }
        : {
            artifactIds,
            picks: [
              { artifactId: first.artifactId, key: 'a' },
              { artifactId: second.artifactId, key: 'b' },
            ],
          },
    );
    const { principalId } = this;
    const checked = await this.gate.check({ principalId, message });
    if (checked.kind !== 'checked') {
      throw new TypeError(`The question was not checked: ${checked.kind}`);
    }
    await this.intake.intake({ ...held, principalId, message });
    await this.gate.attach({ principalId, questionId: message.id, message });
    await this.gate.reconsider({
      principalId,
      questionId: message.id,
      verdict: null,
    });
    return message.id;
  }

  /** The artifact as the intake holds it when it starts checking a version, before any question is tied to it. */
  async snapshot(pending: PendingArtifact): Promise<ArtifactRecord> {
    const artifact = await this.artifacts.find({
      artifactId: pending.artifactId,
    });
    if (artifact === null) {
      throw new TypeError('The artifact was not recorded');
    }
    return artifact;
  }

  /** Accepts the version and tells the gate, as the intake does, from `snapshot` when given. */
  async accept(
    pending: PendingArtifact,
    snapshot?: ArtifactRecord,
  ): Promise<void> {
    await this.artifacts.markAccepted({ versionId: pending.versionId });
    await this.settled(pending, { snapshot });
  }

  /** Rejects the version for a problem and tells the gate, as the intake does, from `snapshot` when given. */
  async reject(
    pending: PendingArtifact,
    snapshot?: ArtifactRecord,
  ): Promise<void> {
    await this.artifacts.markRejected({
      versionId: pending.versionId,
      problems: [{ code: 'external-resource', message: 'Loads from outside.' }],
    });
    await this.settled(pending, { snapshot });
  }

  /** Tells the gate again about a version that is already settled, as a retried delivery does. */
  async redeliver(pending: PendingArtifact): Promise<void> {
    await this.settled(pending, { redelivery: true });
  }

  private async record(props: {
    artifactId: string;
    version: number;
    title?: string;
    kind?: ArtifactKind;
    audience?: ArtifactAudience;
  }): Promise<PendingArtifact> {
    const versionId = randomUUID();
    await this.artifacts.recordVersion(
      GateArtifactVersions.input({
        principalId: this.principalId,
        versionId,
        ...props,
      }),
    );
    return { artifactId: props.artifactId, versionId };
  }

  private async settled(
    pending: PendingArtifact,
    options: { snapshot?: ArtifactRecord | undefined; redelivery?: boolean },
  ): Promise<void> {
    const artifact: ArtifactRecord | null =
      options.snapshot ??
      (await this.artifacts.find({ artifactId: pending.artifactId }));
    const version = await this.artifacts.latest({
      artifactId: pending.artifactId,
    });
    if (artifact === null || version === null) {
      throw new TypeError('The artifact was not recorded');
    }
    await this.verdicts.settled({
      principalId: this.principalId,
      artifact,
      version,
      redelivery: options.redelivery === true,
    });
  }

  /** The gate over in-memory records, for a bench account that has an owner. */
  static async inMemory(): Promise<ArtifactGateWorld> {
    const accounts = new ServiceAccountHarness();
    const created = await accounts.createAccount({
      cookie: await accounts.signIn(),
      account: bench,
    });
    const questions = new InMemoryAgentQuestions();
    const world = new InMemoryArtifactWorld();
    const items = new InMemoryNeedsYouItems({
      records: new InMemoryAgentRecords(),
      artifacts: world.artifacts,
      asks: {
        questions,
        artifacts: world.artifacts,
        comments: world.comments,
        thumbnailOrigin: GateThumbnails.ORIGIN,
      },
    });
    return new ArtifactGateWorld({
      principalId: created.serviceAccount.id,
      questions,
      intake: new InMemoryAgentQuestionIntake({ questions, items }),
      items,
      artifacts: world.artifacts,
      cards: items.cards,
      renders: world.renders,
      comments: world.comments,
      liveEvents: new InProcessLiveEvents(),
      principals: accounts.repository,
    });
  }

  /** The gate over Postgres, for the studio Mac the question fixtures use. */
  static onPostgres(store: AgentQuestionsDatabase): ArtifactGateWorld {
    const { database } = store;
    const intake = new AgentQuestionIntakeWorld(store);
    return new ArtifactGateWorld({
      principalId: questionIds.studioMac,
      questions: intake.questions,
      intake: intake.intake,
      items: new DrizzleNeedsYouItemRepository({
        database,
        thumbnailOrigin: GateThumbnails.ORIGIN,
      }),
      artifacts: new DrizzleArtifacts({ database }),
      cards: new DrizzleNeedsYouItemArtifactCards({
        database,
        thumbnailOrigin: GateThumbnails.ORIGIN,
      }),
      renders: new DrizzleArtifactRenders({ database }),
      comments: new DrizzleArtifactComments({ database }),
      liveEvents: new InProcessLiveEvents(),
      principals: new DrizzleServicePrincipalRepository({ database }),
    });
  }
}

import { DBOS } from '@dbos-inc/dbos-sdk';
import { z } from 'zod';

import {
  NeedsYouEvent,
  type NeedsYouLiveEvent,
} from '#src/agents/contracts/needs-you-event.ts';
import type { AgentNeedsYouItem } from '#src/agents/contracts/needs-you-item.ts';
import { NeedsYouItemAsks } from '#src/agents/repositories/needs-you-item-asks/needs-you-item-asks.ts';
import type { ArtifactComments } from '#src/artifacts/repositories/artifact-comments/artifact-comments.ts';
import type { Artifacts } from '#src/artifacts/repositories/artifacts/artifacts.ts';
import type { ServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import type { LiveEventPublisher } from '#src/live/services/live-events/live-events.ts';
import type { AgentQuestionRecord } from '#src/questions/contracts/agent-question-record.ts';
import {
  QuestionClosedEvent,
  type QuestionClosedLiveEvent,
} from '#src/questions/contracts/question-closed-event.ts';
import type { AgentQuestionRepository } from '#src/questions/repositories/agent-questions/agent-question-repository.ts';

const liveQuestionAnnouncementsPropsSchema = z.object({
  liveEvents:
    z.custom<LiveEventPublisher<NeedsYouLiveEvent | QuestionClosedLiveEvent>>(),
  principals: z.custom<Pick<ServicePrincipalRepository, 'find'>>(),
  questions:
    z.custom<Pick<AgentQuestionRepository, 'listOpenForNeedsYouItem'>>(),
  artifacts: z.custom<Pick<Artifacts, 'historiesForQuestions'>>(),
  comments: z.custom<Pick<ArtifactComments, 'openCounts'>>(),
  thumbnailOrigin: z
    .url()
    .nullable()
    .describe(
      'The origin thumbnails are served from. Null while artifact storage is not configured, when no thumbnail can exist.',
    ),
});

export interface QuestionAnnouncements {
  /** Announces, once a question has committed, each lost-session item it resolved as `needs-you.resolved` and then the item that asks the person as `needs-you.opened`, with every open question as `asks`. The push bridge pushes an item once, so announcing it again updates its card without a second push, and pushes each permission ask once on its own. Nothing is announced for a principal without an owner, and a failure to announce is logged, never thrown. */
  opened(props: {
    principalId: string;
    item: AgentNeedsYouItem | null;
    resolved: AgentNeedsYouItem[];
  }): Promise<void>;
  /** Announces a question that ended without an answer from Dash: `needs-you.resolved` for the item it settled, when it settled one, and `question.closed` for the card. */
  closed(props: {
    principalId: string;
    question: AgentQuestionRecord;
    item: AgentNeedsYouItem | null;
    outcome: 'answered' | 'withdrawn';
    answeredIn: 'terminal' | null;
    reason: 'away-off' | 'agent' | null;
  }): Promise<void>;
}

/** Publishes what happened to questions on Mission Control's live events, to the person who owns the reporting account. */
export class LiveQuestionAnnouncements implements QuestionAnnouncements {
  private readonly liveEvents: LiveEventPublisher<
    NeedsYouLiveEvent | QuestionClosedLiveEvent
  >;
  private readonly principals: Pick<ServicePrincipalRepository, 'find'>;
  private readonly questions: Pick<
    AgentQuestionRepository,
    'listOpenForNeedsYouItem'
  >;
  private readonly artifacts: Pick<Artifacts, 'historiesForQuestions'>;
  private readonly comments: Pick<ArtifactComments, 'openCounts'>;
  private readonly thumbnailOrigin: string | null;

  constructor(props: z.input<typeof liveQuestionAnnouncementsPropsSchema>) {
    const parsed = liveQuestionAnnouncementsPropsSchema.parse(props);
    this.liveEvents = parsed.liveEvents;
    this.principals = parsed.principals;
    this.questions = parsed.questions;
    this.artifacts = parsed.artifacts;
    this.comments = parsed.comments;
    this.thumbnailOrigin = parsed.thumbnailOrigin;
  }

  async opened(props: {
    principalId: string;
    item: AgentNeedsYouItem | null;
    resolved: AgentNeedsYouItem[];
  }): Promise<void> {
    if (props.item === null && props.resolved.length === 0) {
      return;
    }
    try {
      const principal = await this.principals.find({ id: props.principalId });
      if (principal?.ownerUserId == null) {
        return;
      }
      const to = {
        userId: principal.ownerUserId,
        workspaceId: principal.workspaceId,
      };
      for (const stale of props.resolved) {
        this.liveEvents.publish(
          NeedsYouEvent.of({
            type: 'needs-you.resolved',
            item: stale,
            ...to,
          }),
        );
      }
      if (props.item === null) {
        return;
      }
      const asks = await this.asksOf({
        item: props.item,
        workspaceId: to.workspaceId,
      });
      this.liveEvents.publish(
        NeedsYouEvent.of({
          type: 'needs-you.opened',
          item: { ...props.item, asks },
          ...to,
        }),
      );
    } catch (error) {
      DBOS.logger.warn(
        `Could not announce a committed agent question: ${String(error)}`,
      );
    }
  }

  async closed(props: {
    principalId: string;
    question: AgentQuestionRecord;
    item: AgentNeedsYouItem | null;
    outcome: 'answered' | 'withdrawn';
    answeredIn: 'terminal' | null;
    reason: 'away-off' | 'agent' | null;
  }): Promise<void> {
    try {
      const principal = await this.principals.find({ id: props.principalId });
      if (principal?.ownerUserId == null) {
        return;
      }
      const userId = principal.ownerUserId;
      if (props.item !== null) {
        this.liveEvents.publish(
          NeedsYouEvent.of({
            type: 'needs-you.resolved',
            userId,
            workspaceId: principal.workspaceId,
            item: props.item,
          }),
        );
      }
      this.liveEvents.publish(
        QuestionClosedEvent.of({
          userId,
          workspaceId: principal.workspaceId,
          questionId: props.question.id,
          sessionId: props.question.sessionId,
          needsYouItemId: props.question.needsYouItemId,
          outcome: props.outcome,
          answeredIn: props.answeredIn,
          reason: props.reason,
        }),
      );
    } catch (error) {
      DBOS.logger.warn(
        `Could not announce a committed agent question close: ${String(error)}`,
      );
    }
  }

  private async asksOf(props: {
    item: AgentNeedsYouItem;
    workspaceId: string;
  }) {
    const open = await this.questions.listOpenForNeedsYouItem(
      props.item.id,
      props.workspaceId,
    );
    const histories = await this.artifacts.historiesForQuestions({
      questionIds: open.map((question) => question.id),
      workspaceId: props.workspaceId,
    });
    const openComments = await this.comments.openCounts({
      workspaceId: props.workspaceId,
      artifactIds: histories.map(({ artifact }) => artifact.id),
    });
    return NeedsYouItemAsks.forQuestions({
      questions: open,
      histories,
      openComments,
      thumbnailOrigin: this.thumbnailOrigin,
    });
  }
}

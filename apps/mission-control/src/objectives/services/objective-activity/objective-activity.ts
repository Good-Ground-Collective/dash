import { z } from 'zod';

import type { NeedsYouAskArtifact } from '#src/agents/contracts/needs-you-ask.ts';
import { NeedsYouItemAskArtifacts } from '#src/agents/repositories/needs-you-item-asks/needs-you-item-ask-artifacts.ts';
import type {
  ArtifactHistory,
  ArtifactTicketMatch,
} from '#src/artifacts/contracts/artifact-records.ts';
import type { ArtifactComments } from '#src/artifacts/repositories/artifact-comments/artifact-comments.ts';
import type { ArtifactTickets } from '#src/artifacts/repositories/artifact-tickets/artifact-tickets.ts';
import type {
  ObjectiveActivityArtifact,
  ObjectiveActivityReport,
  ObjectiveActivityWaiting,
  ObjectiveTicket,
} from '#src/objectives/contracts/objective-activity.ts';
import { TicketRef } from '#src/objectives/definitions/ticket-refs/ticket-ref.ts';
import { ObjectiveNotFoundError } from '#src/objectives/errors.ts';
import type { ObjectiveRecordReader } from '#src/objectives/repositories/objective-records/objective-record-reader.ts';
import { ObjectiveTickets } from '#src/objectives/services/objective-activity/objective-tickets.ts';
import type { AgentQuestionTicketMatch } from '#src/questions/contracts/agent-question-ticket-match.ts';
import type { AgentQuestionTickets } from '#src/questions/repositories/agent-question-tickets/agent-question-tickets.ts';

/** How many artifacts an objective's activity lists. */
export const objectiveActivityArtifactLimit = 20;

const trackedObjectiveActivityPropsSchema = z.object({
  reader: z.custom<Pick<ObjectiveRecordReader, 'recordsFor'>>(),
  artifacts: z.custom<ArtifactTickets>(),
  comments: z.custom<Pick<ArtifactComments, 'openCounts'>>(),
  questions: z.custom<AgentQuestionTickets>(),
  thumbnailOrigin: z
    .string()
    .nullable()
    .describe(
      'Where thumbnails are served from. With none, artifacts are listed without one.',
    ),
});

export interface ObjectiveActivity {
  /** What agents published for the objective's tickets and what they wait on `userId` for. Rejects with `ObjectiveNotFoundError` when `id` is no initiative or epic of the person's. */
  read(props: { userId: string; id: string }): Promise<ObjectiveActivityReport>;
}

/** The work of the person's own agents on an objective, found by the tickets their artifacts and questions link to. */
export class TrackedObjectiveActivity implements ObjectiveActivity {
  private readonly reader: Pick<ObjectiveRecordReader, 'recordsFor'>;
  private readonly artifacts: ArtifactTickets;
  private readonly comments: Pick<ArtifactComments, 'openCounts'>;
  private readonly questions: AgentQuestionTickets;
  private readonly thumbnailOrigin: string | null;

  constructor(props: z.input<typeof trackedObjectiveActivityPropsSchema>) {
    const valid = trackedObjectiveActivityPropsSchema.parse(props);
    this.reader = valid.reader;
    this.artifacts = valid.artifacts;
    this.comments = valid.comments;
    this.questions = valid.questions;
    this.thumbnailOrigin = valid.thumbnailOrigin;
  }

  async read(props: {
    userId: string;
    id: string;
  }): Promise<ObjectiveActivityReport> {
    const connections = await this.reader.recordsFor({
      connectedBy: props.userId,
    });
    const urls = ObjectiveTickets.urlsUnder({ connections, id: props.id });
    if (urls === null) {
      throw new ObjectiveNotFoundError({ id: props.id });
    }

    const tickets = TrackedObjectiveActivity.ticketsByRef(urls);
    const refs = new Set(tickets.keys());
    const [matches, waiting] = await Promise.all([
      this.artifacts.forTicketRefs({
        ownerUserId: props.userId,
        refs,
        limit: objectiveActivityArtifactLimit,
      }),
      this.questions.openForTicketRefs({ ownerUserId: props.userId, refs }),
    ]);

    return {
      artifacts: await this.artifactItems({ matches, tickets }),
      waiting: TrackedObjectiveActivity.waitingItems({ waiting, tickets }),
    };
  }

  private async artifactItems(props: {
    matches: readonly ArtifactTicketMatch[];
    tickets: ReadonlyMap<string, ObjectiveTicket>;
  }): Promise<ObjectiveActivityArtifact[]> {
    const histories = props.matches.map(({ history }) => history);
    const openComments = await this.comments.openCounts({
      artifactIds: histories.map(({ artifact }) => artifact.id),
    });
    const shown = NeedsYouItemAskArtifacts.of({
      histories,
      openComments,
      thumbnailOrigin: this.thumbnailOrigin,
    });

    return props.matches.flatMap(({ history, ref, reporterName }) => {
      const artifact = shown.find(
        ({ artifactId }) => artifactId === history.artifact.id,
      );
      const ticket = props.tickets.get(ref);
      return artifact === undefined || ticket === undefined
        ? []
        : TrackedObjectiveActivity.artifactItem({
            history,
            artifact,
            ticket,
            reporterName,
          });
    });
  }

  private static waitingItems(props: {
    waiting: readonly AgentQuestionTicketMatch[];
    tickets: ReadonlyMap<string, ObjectiveTicket>;
  }): ObjectiveActivityWaiting[] {
    return props.waiting.flatMap(({ question, ref, reporterName }) => {
      const ticket = props.tickets.get(ref);
      const first = question.message.payload.questions[0];
      return ticket === undefined || first === undefined
        ? []
        : [
            {
              questionId: question.id,
              needsYouItemId: question.needsYouItemId,
              question: first.question,
              agent: question.agentId ?? reporterName,
              ticket,
            },
          ];
    });
  }

  private static ticketsByRef(
    urls: readonly string[],
  ): Map<string, ObjectiveTicket> {
    const tickets = new Map<string, ObjectiveTicket>();
    for (const url of urls) {
      const ref = TicketRef.of(url);
      if (ref !== null && !tickets.has(ref)) {
        tickets.set(ref, { label: TicketRef.label(url), url });
      }
    }
    return tickets;
  }

  private static artifactItem(props: {
    history: ArtifactHistory;
    artifact: NeedsYouAskArtifact;
    ticket: ObjectiveTicket;
    reporterName: string;
  }): ObjectiveActivityArtifact[] {
    const { history, artifact } = props;
    const variant = artifact.variants[0];
    if (variant === undefined) {
      return [];
    }

    const wideOnly =
      artifact.widths.length > 0 && !artifact.widths.includes('compact');
    return [
      {
        artifactId: artifact.artifactId,
        title: artifact.title,
        kind: artifact.kind,
        agent: history.artifact.agentId ?? props.reporterName,
        ticket: props.ticket,
        version: artifact.version,
        openComments: artifact.openComments,
        thumbnailUrl: variant.thumbnails[wideOnly ? 'wide' : 'compact'] ?? null,
        variantKey: variant.key,
        questionId: history.artifact.questionId,
        updatedAt: history.artifact.updatedAt.toISOString(),
      },
    ];
  }
}

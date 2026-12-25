import { z } from 'zod';

import { NeedsYouItemAskArtifacts } from '#src/agents/repositories/needs-you-item-asks/needs-you-item-ask-artifacts.ts';
import type { ArtifactTicketMatch } from '#src/artifacts/contracts/artifact-records.ts';
import type { ArtifactComments } from '#src/artifacts/repositories/artifact-comments/artifact-comments.ts';
import type { ArtifactTickets } from '#src/artifacts/repositories/artifact-tickets/artifact-tickets.ts';
import type {
  ObjectiveActivityArtifact,
  ObjectiveActivityReport,
  ObjectiveTicket,
} from '#src/objectives/contracts/objective-activity.ts';
import { TicketRef } from '#src/tickets/definitions/ticket-refs/ticket-ref.ts';
import { ObjectiveNotFoundError } from '#src/objectives/errors.ts';
import type { ObjectiveRecordReader } from '#src/objectives/repositories/objective-records/objective-record-reader.ts';
import { ObjectiveActivityItems } from '#src/objectives/services/objective-activity/objective-activity-items.ts';
import { ObjectiveTickets } from '#src/objectives/services/objective-activity/objective-tickets.ts';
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
  /** What the workspace's agents published for the objective's tickets, and what the agents `userId` owns wait on them for. Rejects with `ObjectiveNotFoundError` when `id` is no initiative or epic of the workspace's. */
  read(props: {
    userId: string;
    workspaceId: string;
    id: string;
  }): Promise<ObjectiveActivityReport>;
}

/** The work on an objective, found by the tickets artifacts and questions link to: the artifacts of the whole workspace, and the open questions of the person's own agents. */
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
    workspaceId: string;
    id: string;
  }): Promise<ObjectiveActivityReport> {
    const connections = await this.reader.recordsFor({
      workspaceId: props.workspaceId,
    });
    const urls = ObjectiveTickets.urlsUnder({ connections, id: props.id });
    if (urls === null) {
      throw new ObjectiveNotFoundError({ id: props.id });
    }

    const tickets = TrackedObjectiveActivity.ticketsByRef(urls);
    const refs = new Set(tickets.keys());
    const [matches, waiting] = await Promise.all([
      this.artifacts.forTicketRefs({
        workspaceId: props.workspaceId,
        refs,
        limit: objectiveActivityArtifactLimit,
      }),
      this.questions.openForTicketRefs({ ownerUserId: props.userId, refs }),
    ]);

    return {
      artifacts: await this.artifactItems({
        ownerUserId: props.userId,
        matches,
        tickets,
      }),
      waiting: ObjectiveActivityItems.waiting({ waiting, tickets }),
    };
  }

  private async artifactItems(props: {
    ownerUserId: string;
    matches: readonly ArtifactTicketMatch[];
    tickets: ReadonlyMap<string, ObjectiveTicket>;
  }): Promise<ObjectiveActivityArtifact[]> {
    const histories = props.matches.map(({ history }) => history);
    const openComments = await this.comments.openCounts({
      artifactIds: histories.map(({ artifact }) => artifact.id),
    });
    const openQuestions = await this.questions.openAmong({
      ownerUserId: props.ownerUserId,
      questionIds: histories.flatMap(({ questionIds }) => questionIds),
    });
    const shown = NeedsYouItemAskArtifacts.of({
      histories,
      openComments,
      thumbnailOrigin: this.thumbnailOrigin,
    });

    return props.matches.flatMap(
      ({ history, ref, reporterName, orderedAt }) => {
        const artifact = shown.find(
          ({ artifactId }) => artifactId === history.artifact.id,
        );
        const ticket = props.tickets.get(ref);
        return artifact === undefined || ticket === undefined
          ? []
          : ObjectiveActivityItems.artifact({
              history,
              artifact,
              ticket,
              reporterName,
              orderedAt,
              openQuestions,
            });
      },
    );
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
}

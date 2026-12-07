import type { NeedsYouAskArtifact } from '#src/agents/contracts/needs-you-ask.ts';
import type { ArtifactHistory } from '#src/artifacts/contracts/artifact-records.ts';
import type {
  ObjectiveActivityArtifact,
  ObjectiveActivityWaiting,
  ObjectiveTicket,
} from '#src/objectives/contracts/objective-activity.ts';
import type { AgentQuestionTicketMatch } from '#src/questions/contracts/agent-question-ticket-match.ts';

/** The items of an objective's activity, as its page lists them. */
export class ObjectiveActivityItems {
  /** The questions waiting on the person, each with the ticket it was matched to. A question with no text, none asking it in Needs you, or of a ticket the objective does not list, is left out. */
  static waiting(props: {
    waiting: readonly AgentQuestionTicketMatch[];
    tickets: ReadonlyMap<string, ObjectiveTicket>;
  }): ObjectiveActivityWaiting[] {
    return props.waiting.flatMap(({ question, ref, reporterName }) => {
      const ticket = props.tickets.get(ref);
      const first = question.message.payload.questions[0];
      const { needsYouItemId } = question;
      return ticket === undefined ||
        first === undefined ||
        needsYouItemId === null
        ? []
        : [
            {
              questionId: question.id,
              needsYouItemId,
              question: first.question,
              agent: question.agentId ?? reporterName,
              ticket,
            },
          ];
    });
  }

  /** One artifact as the page lists it, or nothing for one without a variant. It names its question only while `openQuestions` holds it, as Studio and the sheet open no other. */
  static artifact(props: {
    history: ArtifactHistory;
    artifact: NeedsYouAskArtifact;
    ticket: ObjectiveTicket;
    reporterName: string;
    /** When the newest accepted version was recorded. */
    orderedAt: Date;
    openQuestions: ReadonlySet<string>;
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
        widths: artifact.widths,
        questionId:
          history.artifact.questionId !== null &&
          props.openQuestions.has(history.artifact.questionId)
            ? history.artifact.questionId
            : null,
        updatedAt: props.orderedAt.toISOString(),
      },
    ];
  }
}

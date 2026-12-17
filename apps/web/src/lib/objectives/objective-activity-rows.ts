import type {
  ObjectiveActivity,
  ObjectiveActivityArtifact,
  ObjectiveActivityWaiting,
} from '#lib/api/objective-activity/objective-activity-contracts.ts';
import { ArtifactsWording } from '#lib/artifacts/artifacts-wording.ts';
import { QuestionMarkdown } from '#lib/questions/question-markdown.ts';

/** One artifact in an objective's Artifacts section. */
export interface ObjectiveArtifactRow {
  id: string;
  title: string;
  kind: ObjectiveActivityArtifact['kind'];
  /** “juniper · acme/app#11 · v2”. */
  meta: string;
  thumbnailUrl: string | null;
  /** “2 open” or “None open”. */
  comments: string;
  hasOpenComments: boolean;
  /** Where it opens: Studio on its open question when it has one, else its own page under Artifacts. */
  href: string;
  questionId: string | null;
  variantKey: string;
  /** The widths its shown version declares; one with only `wide` can't open in a phone's sheet. */
  widths: ('compact' | 'wide')[];
}

/** What the Artifacts heading says about all of them. */
export interface ObjectiveArtifactsHeading {
  count: number;
  /** “3 · 3 open comments”. */
  summary: string;
}

/** One open question waiting on the viewer for the objective's tickets. */
export interface ObjectiveWaitingRow {
  questionId: string;
  needsYouItemId: string;
  question: string;
  agent: string;
  ticketLabel: string;
  ticketUrl: string;
}

/** The artifacts and waiting questions of an objective, as its page words and orders them. */
export class ObjectiveActivityRows {
  static artifacts(activity: ObjectiveActivity): ObjectiveArtifactRow[] {
    return activity.artifacts.map((artifact) =>
      ObjectiveActivityRows.artifactOf(artifact),
    );
  }

  static waiting(activity: ObjectiveActivity): ObjectiveWaitingRow[] {
    return activity.waiting.map((waiting) =>
      ObjectiveActivityRows.waitingOf(waiting),
    );
  }

  static heading(activity: ObjectiveActivity): ObjectiveArtifactsHeading {
    const count = activity.artifacts.length;
    const open = activity.artifacts.reduce(
      (sum, { openComments }) => sum + openComments,
      0,
    );
    const comments =
      open === 0
        ? 'no open comments'
        : ArtifactsWording.openComments(open).toLowerCase();
    return { count, summary: `${String(count)} · ${comments}` };
  }

  private static artifactOf(
    artifact: ObjectiveActivityArtifact,
  ): ObjectiveArtifactRow {
    return {
      id: artifact.artifactId,
      title: artifact.title,
      kind: artifact.kind,
      meta: [
        artifact.agent,
        artifact.ticket.label,
        ArtifactsWording.version(artifact.version),
      ].join(' · '),
      thumbnailUrl: artifact.thumbnailUrl,
      comments:
        artifact.openComments === 0
          ? 'None open'
          : `${String(artifact.openComments)} open`,
      hasOpenComments: artifact.openComments > 0,
      href:
        artifact.questionId === null
          ? `/artifacts/${encodeURIComponent(artifact.artifactId)}`
          : `/questions/${artifact.questionId}?artifact=${artifact.artifactId}`,
      questionId: artifact.questionId,
      variantKey: artifact.variantKey,
      widths: artifact.widths,
    };
  }

  private static waitingOf(
    waiting: ObjectiveActivityWaiting,
  ): ObjectiveWaitingRow {
    return {
      questionId: waiting.questionId,
      needsYouItemId: waiting.needsYouItemId,
      question: QuestionMarkdown.summary(waiting.question),
      agent: waiting.agent,
      ticketLabel: waiting.ticket.label,
      ticketUrl: waiting.ticket.url,
    };
  }
}

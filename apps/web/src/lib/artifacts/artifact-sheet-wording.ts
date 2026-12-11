import type {
  NeedsYouAsk,
  NeedsYouAskArtifact,
} from '#lib/needs-you/needs-you-ask-contracts.ts';
import { ArtifactsWording } from '#lib/artifacts/artifacts-wording.ts';
import { QuestionMarkdown } from '#lib/questions/question-markdown.ts';

/** What a person is being asked to do with the artifact in the sheet. */
export type ArtifactSheetMode = 'Review' | 'Choose' | 'Comment';

/** The words the artifact sheet shows. */
export class ArtifactSheetWording {
  static readonly BACK_LABEL = 'Back to the questions';
  static readonly STUDIO = 'Studio';
  static readonly SHOW_CONTEXT = 'Show context';
  static readonly HIDE_CONTEXT = 'Hide context';
  static readonly MORE = 'More';
  static readonly LESS = 'Less';
  static readonly CLOSE = 'Close';
  static readonly WIDTH = 'compact';
  static readonly OTHER = 'Other…';
  static readonly REPLY = 'Reply';

  /** “Sheet: Which layout should the Benches page use?”, which keeps the sheet apart from the Questions stack. */
  static title(ask: NeedsYouAsk): string {
    return `Sheet: ${QuestionMarkdown.summary(ask.questions[0]?.question ?? 'Artifact')}`;
  }

  /** “Choose” when an option picks a variant; otherwise “Comment” when an artifact is a mockup to mark up (HTML or an image); otherwise “Review” for a flow or document to react to (Markdown or Mermaid). */
  static mode(ask: NeedsYouAsk): ArtifactSheetMode {
    const picksVariant = ask.questions.some((question) =>
      question.options.some((option) => option.variant !== undefined),
    );
    if (picksVariant) return 'Choose';
    const marksUp = (ask.artifacts ?? []).some(
      (artifact) => artifact.kind === 'html' || artifact.kind === 'image',
    );
    return marksUp ? 'Comment' : 'Review';
  }

  /** Where Studio shows the question, on the web origin. */
  static studioPath(questionId: string): string {
    return `/questions/${questionId}`;
  }

  /** “1 of 3”. */
  static position(props: { position: number; total: number }): string {
    return `${props.position + 1} of ${props.total}`;
  }

  /** “Benches layout · v3 · sandboxed”. */
  static frameLabel(artifact: NeedsYouAskArtifact): string {
    return `${artifact.title} · ${ArtifactsWording.version(artifact.version)} · sandboxed`;
  }

  /** “A Dense table”, the name of a variant's tab. */
  static tab(variant: NeedsYouAskArtifact['variants'][number]): string {
    return `${variant.key} ${variant.label}`;
  }

  /** What a pick button says: “Choose A” for an option that stands for a variant, else the option's own label. */
  static pick(props: { label: string; variantKey: string | null }): string {
    return props.variantKey === null
      ? props.label
      : `Choose ${props.variantKey}`;
  }

  /** The line under the frame after the artifact proposed a pick. */
  static proposedPick(agent: string): string {
    return `Picked inside the artifact. Nothing goes to ${agent} until you press Send.`;
  }

  /** The line under the frame after the artifact proposed a note. */
  static proposedNote(agent: string): string {
    return `Note added from the artifact. Nothing goes to ${agent} until you press Send.`;
  }

  /** “Updated to v4”. */
  static updated(version: number): string {
    return `Updated to ${ArtifactsWording.version(version)}`;
  }
}

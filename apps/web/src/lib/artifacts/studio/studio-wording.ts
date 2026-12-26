import type { QuestionClosingLine } from '#lib/questions/answering/closing/question-closing-wording.ts';
import type { OpenQuestion } from '#lib/needs-you/needs-you-item-kinds.ts';
import { NeedsYouPanelLink } from '#lib/needs-you/needs-you-panel-link.ts';
import { QuestionWording } from '#lib/questions/question-wording.ts';

export class StudioWording {
  static readonly BACK = 'Back';
  static readonly BACK_TO_NEEDS_YOU = 'Needs you';
  static readonly COMPARE = 'Compare';
  static readonly VIEW_LABEL = 'View';
  static readonly WIDTH_LABEL = 'Width';
  static readonly COMPACT = 'Compact';
  static readonly WIDE = 'Wide';
  static readonly CONTEXT = 'Context';
  static readonly CHOOSE_THIS = 'Choose this';
  static readonly SANDBOXED = 'sandboxed';
  static readonly NO_ARTIFACT =
    'This question has no artifact to look at. Answer it from the panel.';
  static readonly NO_COMMENTS = 'No comments yet.';
  static readonly COMMENTS_FAILED = 'Comments could not be loaded.';
  static readonly NOTE_FAILED = 'The note could not be sent. Try again.';
  static readonly POST_NOTE = 'Send note';
  static readonly CLOSE = 'Close';
  static readonly ANSWER_OPTIONS = 'Answer';
  static readonly SENDING = 'Sending…';
  static readonly WHOLE_ARTIFACT = 'Whole artifact';
  static readonly RESOLVED = 'Resolved';
  static readonly RESOLVE = 'Resolve';
  static readonly RESOLVE_FAILED =
    'The comment could not be resolved. Try again.';
  static readonly PHONE_NO_ARTIFACT =
    'This question has no artifact to look at. Answer it from Needs you.';
  static readonly PHONE_WIDE_ONLY =
    'This artifact is built for a wide screen. Open it on a desktop, or answer from Needs you.';
  static readonly LOAD_FAILED =
    'Mission Control could not send this question. Try again in a moment.';

  /** The label of the way back to `backHref`: Needs you when that is where it leads, else a neutral Back. */
  static backLabel(backHref: string): string {
    return backHref === NeedsYouPanelLink.href()
      ? StudioWording.BACK_TO_NEEDS_YOU
      : StudioWording.BACK;
  }

  /** “juniper · dash · #109 · asked 4m ago”, leaving out what the agent did not link. */
  static byline(props: { question: OpenQuestion; now: Date }): string {
    const chips = QuestionWording.chips(props.question);
    const labelOf = (key: 'repository' | 'ticket') =>
      chips.find((chip) => chip.key === key)?.label;
    return [
      QuestionWording.agent(props.question),
      labelOf('repository'),
      labelOf('ticket'),
      QuestionWording.asked({
        openedAt: props.question.ask.openedAt,
        now: props.now,
      }),
    ]
      .filter((part): part is string => part !== undefined)
      .join(' · ');
  }

  static variant(key: string): string {
    return `Variant ${key}`;
  }

  static only(variantKey: string): string {
    return `${variantKey} only`;
  }

  /** One variant is reviewed directly, not chosen between: Studio and the phone sheet drop the variant letter and comparison controls for it. */
  static isSingle(variants: readonly unknown[]): boolean {
    return variants.length === 1;
  }

  /** “A · Dense table” among several variants; just “Dense table” for the only one. */
  static frameTitle(
    variant: { key: string; label: string },
    variants: readonly unknown[],
  ): string {
    return StudioWording.isSingle(variants)
      ? variant.label
      : `${variant.key} · ${variant.label}`;
  }

  /** “Benches layout · sandboxed”, what the frame is. */
  static frameFile(artifactTitle: string): string {
    return `${artifactTitle} · ${StudioWording.SANDBOXED}`;
  }

  static version(version: number): string {
    return `v${version}`;
  }

  /** “v3 of 3”, the version menu's button. */
  static versionOf(props: { shown: number; latest: number }): string {
    return `${StudioWording.version(props.shown)} of ${props.latest}`;
  }

  /** “Viewing v1 of 3”, which marks that the frames show an earlier version. */
  static viewing(props: { shown: number; latest: number }): string {
    return `Viewing ${StudioWording.versionOf(props)}`;
  }

  /** “Back to v3”, which returns the frames to the newest version. */
  static backTo(latest: number): string {
    return `Back to ${StudioWording.version(latest)}`;
  }

  /** “Updated to v4”, which says the frames moved to a new version. */
  static updatedTo(version: number): string {
    return `Updated to ${StudioWording.version(version)}`;
  }

  static commentsHeading(count: number): string {
    return `Comments · ${count}`;
  }

  static notePlaceholder(agent: string): string {
    return `General note for ${agent}`;
  }

  static noteSent(agent: string): string {
    return `Sent to ${agent}`;
  }

  /** What a comment still waiting on the agent says. */
  static noteWaiting(agent: string): string {
    return `${agent} reads it on its next step and answers with a new version or a question.`;
  }

  /** What a comment a newer version answered says. */
  static noteAddressed(props: { agent: string; version: number }): string {
    return `${props.agent} made ${StudioWording.version(props.version)}`;
  }

  /** “v3 · Variant A · “Tool””, which says when and where a comment was made and what it is pinned to. */
  static threadMeta(props: {
    on: string;
    where: string;
    snippet: string | null;
  }): string {
    const place = `${props.on} · ${props.where}`;
    return props.snippet === null ? place : `${place} · “${props.snippet}”`;
  }

  /** “Resolve comment 3”, which names the button for someone using a screen reader. */
  static resolveLabel(number: number): string {
    return `${StudioWording.RESOLVE} comment ${number}`;
  }

  /** “See v3”, which shows the version that addressed a comment. */
  static see(version: number): string {
    return `See ${StudioWording.version(version)}`;
  }

  /** “Not attached in v4”, a comment whose element the shown version no longer has. */
  static notAttached(shown: number): string {
    return `Not attached in ${StudioWording.version(shown)}`;
  }

  /** What a comment that lost its pin says. A passage is found again only by its exact quote and what surrounded it, so one that was edited is not guessed at. */
  static notAttachedDetail(props: {
    made: number;
    shown: number;
    subject: 'element' | 'passage';
  }): string {
    const made = StudioWording.version(props.made);
    const shown = StudioWording.version(props.shown);
    return props.subject === 'passage'
      ? `Made on ${made}. That passage is not in ${shown} as it was written, so it is not marked.`
      : `Made on ${made}. Nothing in ${shown} matches that element, so it has no pin.`;
  }

  /** The status line after the answer went to the agent from this page. */
  static sent(agent: string): QuestionClosingLine {
    return {
      kind: 'elsewhere',
      line: `Sent to ${agent}. It resumes now.`,
      tone: 'ok',
      nobodyWaiting: false,
    };
  }
}

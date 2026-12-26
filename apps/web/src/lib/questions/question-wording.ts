import type { NeedsYouAskQuestion } from '#lib/needs-you/needs-you-ask-contracts.ts';
import type { OpenQuestion } from '#lib/needs-you/needs-you-item-kinds.ts';
import { NeedsYouWording } from '#lib/needs-you/needs-you-wording.ts';
import { QuestionActions } from '#lib/questions/question-actions.ts';

/** One of the places a question comes from, shown as a chip; `href` is set only for an https address. */
export interface QuestionLinkChip {
  key: 'repository' | 'branch' | 'ticket' | 'pullRequest';
  label: string;
  href: string | null;
}

const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;

/** The words a question card shows. */
export class QuestionWording {
  static readonly SOMETHING_ELSE = 'Something else…';
  static readonly SOMETHING_ELSE_FIELD = 'Something else';

  /** “asked 4m ago”, “asked 3h ago”, “asked 2d ago”, or “asked just now” under a minute. */
  static asked(props: { openedAt: Date; now: Date }): string {
    const elapsed = Math.max(0, props.now.getTime() - props.openedAt.getTime());
    if (elapsed < minute) return 'asked just now';
    if (elapsed < hour) return `asked ${Math.floor(elapsed / minute)}m ago`;
    if (elapsed < day) return `asked ${Math.floor(elapsed / hour)}h ago`;
    return `asked ${Math.floor(elapsed / day)}d ago`;
  }

  /** “claude-code · studio-mini · asked 4m ago”, leaving out what the item's session has not reported. The age is the question's own, as an item can carry several questions asked at different times. */
  static byline(props: { question: OpenQuestion; now: Date }): string {
    const { item } = props.question;
    const { now } = props;
    return [
      item.where?.harness,
      item.where === null
        ? undefined
        : (item.where.machine ?? item.where.benchId),
      QuestionWording.asked({ openedAt: props.question.ask.openedAt, now }),
    ]
      .filter((part): part is string => part !== undefined && part !== null)
      .join(' · ');
  }

  /** The agent that asked, as a Needs you row names it. */
  static agent(question: OpenQuestion): string {
    return NeedsYouWording.agent(question.item);
  }

  /** The chips for the links the agent sent, in reading order. */
  static chips(question: OpenQuestion): QuestionLinkChip[] {
    const links = question.ask.links;
    if (links === undefined) return [];
    const keys = ['repository', 'branch', 'ticket', 'pullRequest'] as const;

    return keys.flatMap((key) => {
      const value = links[key];
      if (value === undefined) return [];
      return [
        {
          key,
          label: QuestionWording.chipLabel(key, value),
          href: QuestionActions.secureAddress(value),
        },
      ];
    });
  }

  /** Whether the agent is stopped until the person answers, in the agent's name. */
  static waiting(question: OpenQuestion): string {
    const agent = QuestionWording.agent(question);
    return question.ask.blocking
      ? `${agent} is waiting for your answer.`
      : `${agent} keeps working while this waits.`;
  }

  /** “Pick any” for a question that takes several answers, else nothing. */
  static pickHint(multiSelect: boolean): string | null {
    return multiSelect ? 'Pick any' : null;
  }

  /** The preview shown beside a single-choice question's options: the option picked, else the recommended option's, else the first option's. `null` when that option has none, or the question takes several answers. `picked` holds option positions, as repeated labels cannot name an option. */
  static preview(
    question: NeedsYouAskQuestion,
    picked: readonly number[] = [],
  ): string | null {
    return QuestionWording.previewed(question, picked)?.preview ?? null;
  }

  /** The label of the option whose preview `preview` returns, `null` when there is none. */
  static previewOption(
    question: NeedsYouAskQuestion,
    picked: readonly number[] = [],
  ): string | null {
    const shown = QuestionWording.previewed(question, picked);
    return shown?.preview === undefined ? null : shown.label;
  }

  /** Whether the options are exactly a yes and a no, which a card shows as one quick row of two buttons. */
  static isYesNo(question: NeedsYouAskQuestion): boolean {
    if (question.multiSelect || question.options.length !== 2) return false;
    const labels = question.options.map((option) =>
      option.label.trim().toLowerCase(),
    );
    return labels.includes('yes') && labels.includes('no');
  }

  private static previewed(
    question: NeedsYouAskQuestion,
    picked: readonly number[],
  ): NeedsYouAskQuestion['options'][number] | undefined {
    if (question.multiSelect) return undefined;
    const [first] = picked;
    if (first !== undefined) return question.options[first];
    return (
      question.options.find(
        (option) => option.label === question.recommended,
      ) ?? question.options[0]
    );
  }

  private static chipLabel(
    key: QuestionLinkChip['key'],
    value: string,
  ): string {
    if (key === 'pullRequest' && /^#\d+$/u.test(value)) return `PR ${value}`;
    return value;
  }
}

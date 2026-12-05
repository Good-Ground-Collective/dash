import type { NeedsYouAskQuestion } from '#lib/needs-you/needs-you-ask-contracts.ts';
import type { OpenQuestion } from '#lib/needs-you/needs-you-item-kinds.ts';
import { NeedsYouWording } from '#lib/needs-you/needs-you-wording.ts';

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
  /** “asked 4m ago”, “asked 3h ago”, “asked 2d ago”, or “asked just now” under a minute. */
  static asked(props: { openedAt: Date; now: Date }): string {
    const elapsed = Math.max(0, props.now.getTime() - props.openedAt.getTime());
    if (elapsed < minute) return 'asked just now';
    if (elapsed < hour) return `asked ${Math.floor(elapsed / minute)}m ago`;
    if (elapsed < day) return `asked ${Math.floor(elapsed / hour)}h ago`;
    return `asked ${Math.floor(elapsed / day)}d ago`;
  }

  /** “claude-code · studio-mini · asked 4m ago”, leaving out what the item's session has not reported. The age is the item's, as a question carries no time of its own. */
  static byline(props: { question: OpenQuestion; now: Date }): string {
    const { item } = props.question;
    const { now } = props;
    return [
      item.where?.harness,
      item.where === null
        ? undefined
        : (item.where.machine ?? item.where.benchId),
      QuestionWording.asked({ openedAt: item.openedAt, now }),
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
          href: QuestionWording.secureAddress(value),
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

  /** The preview shown beside a single-choice question's options: the recommended option's, else the first option's. `null` when that option has none, or the question takes several answers. */
  static preview(question: NeedsYouAskQuestion): string | null {
    return QuestionWording.previewed(question)?.preview ?? null;
  }

  /** The label of the option whose preview `preview` returns, `null` when there is none. */
  static previewOption(question: NeedsYouAskQuestion): string | null {
    const shown = QuestionWording.previewed(question);
    return shown?.preview === undefined ? null : shown.label;
  }

  private static previewed(
    question: NeedsYouAskQuestion,
  ): NeedsYouAskQuestion['options'][number] | undefined {
    if (question.multiSelect) return undefined;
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

  private static secureAddress(value: string): string | null {
    return URL.canParse(value) && new URL(value).protocol === 'https:'
      ? value
      : null;
  }
}

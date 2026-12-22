import type { NeedsYouAsk } from '#lib/needs-you/needs-you-ask-contracts.ts';

/** One page an agent asks the person to open, safe to put in a link. */
export interface QuestionActionLink {
  label: string;
  href: string;
}

/** The action links a question card shows. */
export class QuestionActions {
  /** The actions of the ask whose address is https, in the agent's order. Any other address is dropped, as the agent that wrote it is not trusted. */
  static of(ask: Pick<NeedsYouAsk, 'actions'>): QuestionActionLink[] {
    return (ask.actions ?? []).flatMap((action) => {
      const href = QuestionActions.secureAddress(action.url);
      return href === null ? [] : [{ label: action.label, href }];
    });
  }

  /** The value when it is an absolute https address, else `null`. */
  static secureAddress(value: string): string | null {
    return URL.canParse(value) && new URL(value).protocol === 'https:'
      ? value
      : null;
  }
}

import { vi } from 'vitest';
import { BrowserLiveEventStream } from '#lib/live/browser-live-event-stream.ts';
import type { FilteredMention } from '#lib/api/mentions/mention-contracts.ts';
import { LiveNeedsYou } from '#lib/needs-you/live-needs-you.ts';
import type {
  AgentNeedsYouItem,
  NeedsYouItem,
} from '#lib/needs-you/needs-you-contracts.ts';
import type { QuestionAnswerEntry } from '#lib/questions/answering/question-answer-contracts.ts';
import { SampleNeedsYouItems } from '#lib/needs-you/__tests__/support/sample-needs-you-items.ts';

class Reads {
  calls = 0;
  answers: NeedsYouItem[][] = [];

  listOpen = async (): Promise<NeedsYouItem[]> => {
    this.calls += 1;
    return this.answers.shift() ?? [];
  };
}

class Dismissals {
  readonly requested: string[] = [];
  readonly artifactCardsRequested: string[] = [];
  readonly mentionsRequested: { provider: string; externalId: string }[] = [];
  failure: Error | null = null;

  dismissMention = async (props: {
    provider: string;
    externalId: string;
  }): Promise<FilteredMention> => {
    this.mentionsRequested.push(props);
    if (this.failure !== null) return Promise.reject(this.failure);
    return {
      id: '5d6b5b1c-0000-4c1a-9a51-2f1f6a3c0001',
      provider: props.provider,
      author: 'Grace Example',
      excerpt: 'Could you review the cart change before Friday?',
      url: 'https://github.com/acme-widgets/storefront/issues/3#issuecomment-1',
      subject: 'acme-widgets/storefront#3 Fix the cart',
      mentionedAt: new Date('2026-11-27T11:00:00.000Z'),
      shown: false,
      override: 'hide',
      verdict: {
        outcome: 'classified',
        fallbackReason: null,
        actionableProbability: 0.9,
        urgency: 3,
        model: 'gpt-6-luna',
        decidedAt: new Date('2026-11-27T11:05:00.000Z'),
      },
    };
  };

  dismissArtifactCard = async (props: { id: string }): Promise<void> => {
    this.artifactCardsRequested.push(props.id);
    if (this.failure !== null) return Promise.reject(this.failure);
  };

  dismiss = async (props: { id: string }): Promise<AgentNeedsYouItem> => {
    this.requested.push(props.id);
    if (this.failure !== null) return Promise.reject(this.failure);
    return {
      ...SampleNeedsYouItems.stopped({
        id: props.id,
        openedAt: '2026-11-27T12:00:00.000Z',
      }),
      resolvedAt: new Date('2026-11-27T12:30:00.000Z'),
    };
  };
}

class Answers {
  readonly sent: {
    itemId: string;
    questionId: string;
    answers: readonly QuestionAnswerEntry[];
  }[] = [];
  failure: Error | null = null;

  answer = async (props: {
    itemId: string;
    questionId: string;
    answers: readonly QuestionAnswerEntry[];
  }): Promise<void> => {
    this.sent.push(props);
    if (this.failure !== null) return Promise.reject(this.failure);
  };
}

export class Following {
  static async flush(): Promise<void> {
    await vi.advanceTimersByTimeAsync(0);
  }

  static of(props: { initial: NeedsYouItem[] }) {
    const reads = new Reads();
    const dismissals = new Dismissals();
    const answers = new Answers();
    const feed = new LiveNeedsYou({
      initial: props.initial,
      stream: new BrowserLiveEventStream({
        baseUrl: 'https://api.example.test',
      }),
      reads,
      dismissals,
      answers,
    });
    return { feed, reads, dismissals, answers };
  }
}

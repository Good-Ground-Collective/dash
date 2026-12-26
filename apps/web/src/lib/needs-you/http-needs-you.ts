import { z } from 'zod';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import {
  jsonTextSchema,
  MissionControlEndpoint,
} from '#lib/api/mission-control-endpoint.ts';
import {
  type FilteredMention,
  filteredMentionSchema,
} from '#lib/api/mentions/mention-contracts.ts';
import {
  type AgentNeedsYouItem,
  agentNeedsYouItemSchema,
  type NeedsYouItem,
  needsYouItemsSchema,
} from '#lib/needs-you/needs-you-contracts.ts';
import { KnownNeedsYouItems } from '#lib/needs-you/listing/known-needs-you-items.ts';
import {
  type QuestionAnswerEntry,
  type QuestionDecision,
  questionAnswerAcceptedSchema,
  questionClosedResponseSchema,
} from '#lib/questions/answering/question-answer-contracts.ts';
import {
  type QuestionRead,
  questionReadSchema,
} from '#lib/questions/answering/question-read-contracts.ts';
import { QuestionClosedAnswerError } from '#lib/questions/answering/sending/question-closed-answer-error.ts';

export const httpNeedsYouPropsSchema = z.object({
  baseUrl: missionControlBaseUrlSchema,
  fetch: z.custom<typeof fetch>((value) => value instanceof Function),
  timeoutMs: z.number().int().positive().default(3000),
});

export type HttpNeedsYouProps = z.input<typeof httpNeedsYouPropsSchema>;

/** What is waiting on the signed-in person. */
export interface NeedsYouReads {
  /** Open items, newest first, at most the 100 newest. An item of a kind this build does not know is left out and logged, so the rest still list; a malformed item of a known kind, or an item with no kind, rejects the whole read. Rejects with a `MissionControlError` when signed out. */
  listOpen(): Promise<NeedsYouItem[]>;
}

/** One question of the signed-in person's, whatever state it is in. */
export interface NeedsYouQuestionReads {
  /** The question `questionId` names, open or closed. Rejects with a `MissionControlError` of status 404 for one that does not exist or is not the person's, or when signed out with 401. */
  readQuestion(props: { questionId: string }): Promise<QuestionRead>;
}

/** What the signed-in person can do about an item. */
export interface NeedsYouDismissals {
  /** Clears a lost agent's item for good, as the Agents page's Dismiss does, and answers it resolved; or clears a request the agent waits on from the person's own list and the agent owner's on every device, answers it still open, and never answers the agent. Rejects with a `MissionControlError` when Mission Control refuses, or with a network error when it can't be reached. */
  dismiss(props: { id: string }): Promise<AgentNeedsYouItem>;
  /** Clears a “to look at” card from the person's Needs you, for opening the artifact and for dismissing the card alike. Rejects with a `MissionControlError` when Mission Control refuses, or with a network error when it can't be reached. */
  dismissArtifactCard(props: { id: string }): Promise<void>;
  /** Hides the mention behind a Needs you item for good, with the same Hide as Settings → Filtered mentions, so it stays closed however the mention is edited. Rejects with a `MissionControlError` when Mission Control refuses, or with a network error when it can't be reached. */
  dismissMention(props: {
    provider: string;
    externalId: string;
  }): Promise<FilteredMention>;
}

/** What the signed-in person can answer from the card stack. */
export interface NeedsYouAnswers {
  /** Answers a question an agent asked under the item, one entry per question in order. Rejects with a `QuestionClosedAnswerError` carrying how it ended when the question is no longer open, with a `MissionControlError` when Mission Control refuses otherwise, or with a network error when it can't be reached. */
  answer(props: {
    itemId: string;
    questionId: string;
    answers: readonly QuestionAnswerEntry[];
    /** Required for a permission ask, and refused for any other question. */
    decision?: QuestionDecision | undefined;
  }): Promise<void>;
}

const closedConflictSchema = jsonTextSchema.pipe(questionClosedResponseSchema);

/** Calls Mission Control's `GET /api/needs-you`, `GET /api/needs-you/:id/question`, `POST /api/needs-you/:id/dismiss`, `POST /api/needs-you/:id/answer` and `POST /mentions/dismiss` with credentials. */
export class HttpNeedsYou
  implements
    NeedsYouReads,
    NeedsYouQuestionReads,
    NeedsYouDismissals,
    NeedsYouAnswers
{
  private readonly endpoint: MissionControlEndpoint;
  private readonly fetcher: typeof fetch;
  private readonly timeoutMs: number;

  constructor(props: HttpNeedsYouProps) {
    const valid = httpNeedsYouPropsSchema.parse(props);
    this.endpoint = new MissionControlEndpoint({ baseUrl: valid.baseUrl });
    this.fetcher = valid.fetch;
    this.timeoutMs = valid.timeoutMs;
  }

  async listOpen(): Promise<NeedsYouItem[]> {
    const list = await this.getJson({
      path: 'api/needs-you',
      schema: needsYouItemsSchema,
    });
    return KnownNeedsYouItems.of(list.items);
  }

  async readQuestion(props: { questionId: string }): Promise<QuestionRead> {
    return this.getJson({
      path: `api/needs-you/${encodeURIComponent(props.questionId)}/question`,
      schema: questionReadSchema,
    });
  }

  async dismiss(props: { id: string }): Promise<AgentNeedsYouItem> {
    const { path, response } = await this.postDismissal(props.id);
    return this.endpoint.read({
      path,
      response,
      schema: agentNeedsYouItemSchema,
    });
  }

  async dismissArtifactCard(props: { id: string }): Promise<void> {
    const { path, response } = await this.postDismissal(props.id);
    await this.endpoint.read({ path, response, schema: z.unknown() });
  }

  async answer(props: {
    itemId: string;
    questionId: string;
    answers: readonly QuestionAnswerEntry[];
    decision?: QuestionDecision | undefined;
  }): Promise<void> {
    const path = `api/needs-you/${encodeURIComponent(props.itemId)}/answer`;
    const response = await this.fetcher(this.endpoint.url(path), {
      method: 'POST',
      credentials: 'include',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        questionId: props.questionId,
        answers: props.answers,
        decision: props.decision,
      }),
      signal: AbortSignal.timeout(this.timeoutMs),
    });

    if (response.status === 409) {
      const conflict = closedConflictSchema.safeParse(
        await response.clone().text(),
      );
      if (conflict.success) {
        throw new QuestionClosedAnswerError({ closed: conflict.data.closed });
      }
    }
    await this.endpoint.read({
      path,
      response,
      schema: questionAnswerAcceptedSchema,
    });
  }

  async dismissMention(props: {
    provider: string;
    externalId: string;
  }): Promise<FilteredMention> {
    const path = 'mentions/dismiss';
    const response = await this.fetcher(this.endpoint.url(path), {
      method: 'POST',
      credentials: 'include',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        provider: props.provider,
        externalId: props.externalId,
      }),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    return this.endpoint.read({
      path,
      response,
      schema: filteredMentionSchema,
    });
  }

  private async postDismissal(
    id: string,
  ): Promise<{ path: string; response: Response }> {
    const path = `api/needs-you/${encodeURIComponent(id)}/dismiss`;
    const response = await this.fetcher(this.endpoint.url(path), {
      method: 'POST',
      credentials: 'include',
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    return { path, response };
  }

  private async getJson<T>(props: {
    path: string;
    schema: z.ZodType<T>;
  }): Promise<T> {
    const { path } = props;
    const response = await this.fetcher(this.endpoint.url(path), {
      credentials: 'include',
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    return this.endpoint.read({ path, response, schema: props.schema });
  }

  /** For the page: global `fetch`, which sends the Mission Control session cookie. */
  static inBrowser(props: { baseUrl: string }): HttpNeedsYou {
    return new HttpNeedsYou({
      baseUrl: props.baseUrl,
      fetch: (input, init) => fetch(input, init),
    });
  }
}

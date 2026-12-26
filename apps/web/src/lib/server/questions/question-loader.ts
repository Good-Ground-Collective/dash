import { error, redirect, type ServerLoadEvent } from '@sveltejs/kit';
import { z } from 'zod';
import {
  type ArtifactCommentReads,
  HttpArtifactComments,
} from '#lib/api/artifact-comments/http-artifact-comments.ts';
import type { PersonName } from '#lib/api/people/person-name-contracts.ts';
import type { ArtifactComment } from '#lib/api/artifact-comments/artifact-comment-contracts.ts';
import { MissionControlError } from '#lib/api/mission-control-error.ts';
import { ReturnTo } from '#lib/auth/return-to.ts';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import { HttpNeedsYou } from '#lib/needs-you/http-needs-you.ts';
import type { NeedsYouItem } from '#lib/needs-you/needs-you-contracts.ts';
import {
  NeedsYouItemKinds,
  type OpenQuestion,
} from '#lib/needs-you/needs-you-item-kinds.ts';
import type { QuestionClosedState } from '#lib/questions/answering/question-answer-contracts.ts';
import type { QuestionRead } from '#lib/questions/answering/question-read-contracts.ts';
import {
  type AuthPageLoadEvent,
  shellDataSchema,
} from '#lib/server/auth-page-loader.ts';

const notYours = 'That question isn’t waiting on you, or it’s gone.';

export const questionLoaderPropsSchema = z.object({
  apiBaseUrl: missionControlBaseUrlSchema,
});

export type QuestionLoaderProps = z.input<typeof questionLoaderPropsSchema>;

export type QuestionPageEvent = AuthPageLoadEvent &
  Pick<ServerLoadEvent, 'params' | 'url'>;

/** The question, the way it ended when it has closed, or `failed` when Mission Control didn't send what is waiting on the person. */
export type QuestionPageState =
  | {
      status: 'loaded';
      question: OpenQuestion;
      /** The comments on the question's artifacts, newest last. `null` when Mission Control couldn't send them. */
      comments: ArtifactComment[] | null;
    }
  | {
      status: 'answered';
      /** How the question ended. */
      closed: QuestionClosedState;
      /** Who answered it in Dash, `null` when nobody is named. */
      answeredBy: PersonName | null;
      /** When it was answered, `null` when no person answered it. */
      answeredAt: string | null;
      /** When the question left the waiting state, whether answered, withdrawn or cancelled. */
      closedAt: string | null;
    }
  | { status: 'failed' };

export interface QuestionPageData {
  state: QuestionPageState;
}

/** Finds one of the workspace's questions for its Studio page: an open one among what is waiting on them, with the comments on its artifacts, or how it ended once it has closed. A failed read never fails the page. */
export interface QuestionLoader {
  /** `/questions/[id]`, for a signed-in person. Answers 404 for a question of another workspace, or one that is open but not waiting on them. */
  readonly load: (event: QuestionPageEvent) => Promise<QuestionPageData>;
}

export class MissionControlQuestionLoader implements QuestionLoader {
  private readonly apiBaseUrl: string;

  constructor(props: QuestionLoaderProps) {
    this.apiBaseUrl = questionLoaderPropsSchema.parse(props).apiBaseUrl;
  }

  readonly load = async (
    event: QuestionPageEvent,
  ): Promise<QuestionPageData> => {
    const shell = shellDataSchema.parse(await event.parent());
    if (shell.viewer === null) {
      redirect(
        303,
        ReturnTo.signInFor(`${event.url.pathname}${event.url.search}`),
      );
    }
    const id = event.params['id'];
    if (id === undefined) error(404, notYours);

    const items = await this.openItems(event);
    if (items === null) return { state: { status: 'failed' } };

    const question = items
      .flatMap((item) => NeedsYouItemKinds.openQuestions(item))
      .find((candidate) => candidate.ask.questionId === id);
    if (question === undefined) return this.closedState({ event, id });

    return {
      state: {
        status: 'loaded',
        question,
        comments: await this.comments({ event, question }),
      },
    };
  };

  /** The page of a question that is not among the open ones: how it ended when it is the workspace's and has closed, else 404, and always 404 for an id that is not a UUID as no question has one. A failed read is `failed` and not a 404, as the question may still exist. */
  private async closedState(props: {
    event: AuthPageLoadEvent;
    id: string;
  }): Promise<QuestionPageData> {
    if (!z.uuid().safeParse(props.id).success) error(404, notYours);
    let read: QuestionRead;
    try {
      read = await new HttpNeedsYou({
        baseUrl: this.apiBaseUrl,
        fetch: props.event.fetch,
      }).readQuestion({ questionId: props.id });
    } catch (failure) {
      if (failure instanceof MissionControlError && failure.status === 404) {
        error(404, notYours);
      }
      console.warn(
        `Mission Control did not send the question: ${String(failure)}`,
      );
      return { state: { status: 'failed' } };
    }
    if (read.outcome === null) error(404, notYours);

    const closed: QuestionClosedState = {
      outcome: read.outcome,
      answeredIn: read.answeredIn,
    };
    if (read.answers !== undefined) closed.answers = read.answers;

    return {
      state: {
        status: 'answered',
        closed,
        answeredBy: read.answeredBy,
        answeredAt: read.answeredAt,
        closedAt: read.closedAt,
      },
    };
  }

  private async openItems(
    event: AuthPageLoadEvent,
  ): Promise<NeedsYouItem[] | null> {
    try {
      return await new HttpNeedsYou({
        baseUrl: this.apiBaseUrl,
        fetch: event.fetch,
      }).listOpen();
    } catch (failure) {
      console.warn(
        `Mission Control did not list what needs the viewer: ${String(failure)}`,
      );
      return null;
    }
  }

  private async comments(props: {
    event: AuthPageLoadEvent;
    question: OpenQuestion;
  }): Promise<ArtifactComment[] | null> {
    const reads: ArtifactCommentReads = new HttpArtifactComments({
      baseUrl: this.apiBaseUrl,
      fetch: props.event.fetch,
    });
    try {
      const lists = await Promise.all(
        (props.question.ask.artifacts ?? []).map(({ artifactId }) =>
          reads.list({ artifactId }),
        ),
      );
      return lists.flat();
    } catch (failure) {
      console.warn(
        `Mission Control did not send the comments on the question: ${String(failure)}`,
      );
      return null;
    }
  }
}

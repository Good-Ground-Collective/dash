import type { AgentQuestion } from '@good-ground-collective/agentic-communication-standards';
import { and, desc, eq, inArray } from 'drizzle-orm';

import type {
  NeedsYouAsk,
  NeedsYouAskArtifact,
} from '#src/agents/contracts/needs-you-ask.ts';
import type { AgentNeedsYouItem } from '#src/agents/contracts/needs-you-item.ts';
import { NeedsYouItemAskArtifacts } from '#src/agents/repositories/needs-you-item-asks/needs-you-item-ask-artifacts.ts';
import type { ArtifactHistory } from '#src/artifacts/contracts/artifact-records.ts';
import { DrizzleArtifactComments } from '#src/artifacts/repositories/artifact-comments/artifact-comments.ts';
import { ArtifactHistories } from '#src/artifacts/repositories/artifacts/artifact-histories.ts';
import type { DatabaseExecutor } from '#src/platform/services/database/database.ts';
import { agentQuestionTable } from '#src/questions/repositories/agent-questions/agent-questions-table.ts';

/** The questions agents asked through their mailbox, as the Needs you items they are linked to show them. */
export class NeedsYouItemAsks {
  /** The ask a stored question makes, carrying the artifacts it is about when it has any. */
  static of(
    question: {
      id: string;
      message: AgentQuestion;
      openedAt: Date;
    },
    artifacts: NeedsYouAskArtifact[] = [],
  ): NeedsYouAsk {
    const { payload } = question.message;
    const ask: NeedsYouAsk = {
      questionId: question.id,
      context: payload.context,
      questions: payload.questions,
      blocking: payload.blocking,
      openedAt: question.openedAt.toISOString(),
    };
    if (payload.links !== undefined) {
      ask.links = payload.links;
    }
    if (payload.actions !== undefined) {
      ask.actions = payload.actions;
    }
    if (payload.permission !== undefined) {
      ask.permission = payload.permission;
    }
    if (artifacts.length > 0) {
      ask.artifacts = artifacts;
    }
    return ask;
  }

  /** The asks of the open questions, each carrying the artifacts it is about among `histories` with their counts in `openComments` and their thumbnails under `thumbnailOrigin`. */
  static forQuestions(props: {
    questions: { id: string; message: AgentQuestion; openedAt: Date }[];
    histories: ArtifactHistory[];
    openComments: ReadonlyMap<string, number>;
    thumbnailOrigin: string | null;
  }): NeedsYouAsk[] {
    return props.questions.map((question) =>
      NeedsYouItemAsks.of(
        question,
        NeedsYouItemAskArtifacts.forQuestion({
          histories: props.histories,
          openComments: props.openComments,
          thumbnailOrigin: props.thumbnailOrigin,
          questionId: question.id,
        }),
      ),
    );
  }

  /** Whether a mailbox question is open and linked to the item. */
  static async hasOpen(props: {
    executor: DatabaseExecutor;
    id: string;
  }): Promise<boolean> {
    const [row] = await props.executor
      .select({ id: agentQuestionTable.id })
      .from(agentQuestionTable)
      .where(
        and(
          eq(agentQuestionTable.needsYouItemId, props.id),
          eq(agentQuestionTable.status, 'open'),
        ),
      )
      .limit(1);
    return row !== undefined;
  }

  /** The items of the workspace, each carrying every open question linked to it, newest first, with those of their artifacts that are in the workspace. Items with no open question linked are left as they are. */
  static async attach(props: {
    executor: DatabaseExecutor;
    items: AgentNeedsYouItem[];
    workspaceId: string;
    thumbnailOrigin: string | null;
  }): Promise<AgentNeedsYouItem[]> {
    if (props.items.length === 0) return props.items;

    const questions = await props.executor
      .select({
        id: agentQuestionTable.id,
        needsYouItemId: agentQuestionTable.needsYouItemId,
        message: agentQuestionTable.message,
        openedAt: agentQuestionTable.openedAt,
      })
      .from(agentQuestionTable)
      .where(
        and(
          inArray(
            agentQuestionTable.needsYouItemId,
            props.items.map((item) => item.id),
          ),
          eq(agentQuestionTable.status, 'open'),
        ),
      )
      .orderBy(desc(agentQuestionTable.openedAt), desc(agentQuestionTable.id));

    const histories = await ArtifactHistories.forQuestions({
      executor: props.executor,
      questionIds: questions.map((question) => question.id),
      workspaceId: props.workspaceId,
    });
    const openComments = await DrizzleArtifactComments.openCountsIn({
      executor: props.executor,
      artifactIds: histories.map(({ artifact }) => artifact.id),
    });

    return props.items.map((item) => {
      const asks = questions
        .filter((question) => question.needsYouItemId === item.id)
        .map((question) =>
          NeedsYouItemAsks.of(
            question,
            NeedsYouItemAskArtifacts.forQuestion({
              histories,
              openComments,
              thumbnailOrigin: props.thumbnailOrigin,
              questionId: question.id,
            }),
          ),
        );
      return asks.length === 0 ? item : { ...item, asks };
    });
  }
}

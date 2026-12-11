import type { AgentNeedsYouItem } from '#src/agents/contracts/needs-you-item.ts';
import { NeedsYouItemAsks } from '#src/agents/repositories/needs-you-item-asks/needs-you-item-asks.ts';
import type { ArtifactComments } from '#src/artifacts/repositories/artifact-comments/artifact-comments.ts';
import type { Artifacts } from '#src/artifacts/repositories/artifacts/artifacts.ts';
import type { AgentQuestionRepository } from '#src/questions/repositories/agent-questions/agent-question-repository.ts';

/** Where the open questions an item asks are found among stored questions, and the artifacts they are about. */
export interface ItemAskLookup {
  questions: Pick<AgentQuestionRepository, 'listOpenForNeedsYouItem'>;
  artifacts: Pick<Artifacts, 'historiesForQuestions'>;
  comments: Pick<ArtifactComments, 'openCounts'>;
  thumbnailOrigin?: string | null;
}

/** The open questions an in-memory item asks, joined as the Drizzle listing joins them. */
export class InMemoryItemAsks {
  /** Whether an open question is linked to the item in `lookup`. */
  static async hasOpen(
    lookup: ItemAskLookup | undefined,
    itemId: string,
  ): Promise<boolean> {
    if (lookup === undefined) {
      return false;
    }
    return (await lookup.questions.listOpenForNeedsYouItem(itemId)).length > 0;
  }

  /** The item carrying every open question linked to it in `lookup`, or as it is when none is open or there is no lookup. */
  static async attach(
    lookup: ItemAskLookup | undefined,
    item: AgentNeedsYouItem,
  ): Promise<AgentNeedsYouItem> {
    if (lookup === undefined) {
      return item;
    }
    const open = await lookup.questions.listOpenForNeedsYouItem(item.id);
    if (open.length === 0) {
      return item;
    }
    const histories = await lookup.artifacts.historiesForQuestions({
      questionIds: open.map(({ id }) => id),
    });
    const openComments = await lookup.comments.openCounts({
      artifactIds: histories.map(({ artifact }) => artifact.id),
    });
    return {
      ...item,
      asks: NeedsYouItemAsks.forQuestions({
        questions: open,
        histories,
        openComments,
        thumbnailOrigin: lookup.thumbnailOrigin ?? null,
      }),
    };
  }
}

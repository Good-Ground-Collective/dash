import type { AgentNeedsYouItem } from '#src/agents/contracts/needs-you-item.ts';
import {
  AgentQuestionFixtures,
  questionIds,
} from '#src/questions/__tests__/support/agent-question-fixtures.ts';
import type { AgentQuestionIntakeWorld } from '#src/questions/__tests__/support/agent-question-intake-world.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

/** An item whose only question is answered, so it is the one a settlement would resolve. */
export class AnsweredItemWorld {
  static async open(
    world: AgentQuestionIntakeWorld,
  ): Promise<AgentNeedsYouItem> {
    const first = AgentQuestionFixtures.message();
    const result = await world.intake.intake({
      workspaceId: foundingWorkspaceId,
      principalId: questionIds.studioMac,
      message: first,
    });
    if (result.kind !== 'recorded' || result.item === null) {
      throw new TypeError('The first question was not linked to an item');
    }
    await world.questions.close(first.id, 'answered', 'terminal');
    return result.item;
  }
}

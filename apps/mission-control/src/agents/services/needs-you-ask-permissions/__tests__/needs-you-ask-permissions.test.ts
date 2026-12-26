import { describe, expect, it, vi } from 'vitest';

import { IosAgentItemScenarios } from '#src/agents/contracts/__tests__/support/ios-agent-item-scenarios.ts';
import type { AgentNeedsYouItem } from '#src/agents/contracts/needs-you-item.ts';
import { NeedsYouAskPermissions } from '#src/agents/services/needs-you-ask-permissions/needs-you-ask-permissions.ts';
import type { QuestionAnswerers } from '#src/questions/services/question-answerers/question-answerers.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const userId = '00000000-0000-4000-8000-0000000000a1';

/** An item of `sessionId` with one permission ask for each of `questionIds`. */
class PermissionItems {
  static of(sessionId: string, questionIds: string[]): AgentNeedsYouItem {
    const item = IosAgentItemScenarios.permissionAsk();
    const [ask] = item.asks ?? [];
    if (ask === undefined) {
      throw new TypeError('The scenario has no permission ask');
    }
    return {
      ...item,
      sessionId,
      asks: questionIds.map((questionId) => ({ ...ask, questionId })),
    };
  }
}

describe('NeedsYouAskPermissions.mark', () => {
  it('looks a session up once and marks all of its permission asks', async () => {
    const mayAnswer = vi.fn<QuestionAnswerers['mayAnswer']>(
      async ({ sessionId }) => sessionId === 'mine',
    );

    const marked = await NeedsYouAskPermissions.mark({
      items: [
        PermissionItems.of('mine', ['q-1', 'q-2']),
        PermissionItems.of('mine', ['q-3']),
        PermissionItems.of('theirs', ['q-4', 'q-5']),
      ],
      userId,
      workspaceId: foundingWorkspaceId,
      answerers: { mayAnswer },
    });

    expect(mayAnswer.mock.calls.map(([props]) => props.sessionId)).toEqual([
      'mine',
      'theirs',
    ]);
    expect(marked).toMatchObject([
      { asks: [{ mayAnswer: true }, { mayAnswer: true }] },
      { asks: [{ mayAnswer: true }] },
      { asks: [{ mayAnswer: false }, { mayAnswer: false }] },
    ]);
  });

  it('looks up two accounts that report the same session id separately', async () => {
    const other = '2f0f6d1e-0000-4c1a-9a51-2f1f6a3c0098';
    const mayAnswer = vi.fn<QuestionAnswerers['mayAnswer']>(
      async ({ principalId }) => principalId === other,
    );

    const marked = await NeedsYouAskPermissions.mark({
      items: [
        PermissionItems.of('shared', ['q-1']),
        { ...PermissionItems.of('shared', ['q-2']), reportedBy: other },
      ],
      userId,
      workspaceId: foundingWorkspaceId,
      answerers: { mayAnswer },
    });

    expect(marked).toMatchObject([
      { asks: [{ mayAnswer: false }] },
      { asks: [{ mayAnswer: true }] },
    ]);
  });
});

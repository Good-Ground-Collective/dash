import type { z } from 'zod';

import { IosAgentItemScenarios } from '#src/agents/contracts/__tests__/support/ios-agent-item-scenarios.ts';
import type {
  NeedsYouItem,
  needsYouItemsSchema,
} from '#src/agents/contracts/needs-you-item.ts';
import type { questionClosedResponseSchema } from '#src/questions/contracts/answer-responses/answer-responses.ts';

/** One Needs you item the iOS app must decode, under the fixture file name it is written to. */
export type ItemScenario = { name: string; item: NeedsYouItem };

/** One 409 `QUESTION_CLOSED` body the iOS app must decode, under its fixture file name. */
export type ClosedScenario = {
  name: string;
  body: z.infer<typeof questionClosedResponseSchema>;
};

/** Realistic Needs you items of every kind `GET /api/needs-you` lists, with fixed ids and timestamps so the fixtures are the same on every run. */
export class IosNeedsYouScenarios {
  static items(): ItemScenario[] {
    return [
      {
        name: 'needs-input-plain-question',
        item: IosAgentItemScenarios.plainQuestion(),
      },
      {
        name: 'needs-input-permission-ask',
        item: IosAgentItemScenarios.permissionAsk(),
      },
      {
        name: 'needs-input-multi-select-artifacts',
        item: IosAgentItemScenarios.multiSelectWithArtifacts(),
      },
      {
        name: 'needs-input-several-artifacts',
        item: IosAgentItemScenarios.severalArtifacts(),
      },
      {
        name: 'needs-input-wide-only-artifact',
        item: IosAgentItemScenarios.wideOnlyArtifact(),
      },
      {
        name: 'needs-input-without-where-summary-asks',
        item: IosAgentItemScenarios.withoutWhereSummaryAsks(),
      },
      {
        name: 'stopped-responding',
        item: IosAgentItemScenarios.stoppedResponding(),
      },
      { name: 'major-break', item: IosNeedsYouScenarios.majorBreak() },
      { name: 'mention', item: IosNeedsYouScenarios.mention() },
      {
        name: 'artifact-to-look-at',
        item: IosNeedsYouScenarios.artifactToLookAt(),
      },
    ];
  }

  /** The listing envelope, newest first by `openedAt` and then by `id`, as the endpoint orders it. */
  static listing(): z.infer<typeof needsYouItemsSchema> {
    const items = IosNeedsYouScenarios.items().map(({ item }) => item);

    return {
      items: items.sort(
        (a, b) =>
          Date.parse(b.openedAt) - Date.parse(a.openedAt) ||
          b.id.localeCompare(a.id),
      ),
    };
  }

  static closedBodies(): ClosedScenario[] {
    return [
      {
        name: 'question-closed-answered',
        body: IosNeedsYouScenarios.closedBody({
          message: 'This question is no longer open to an answer.',
          closed: {
            outcome: 'answered',
            answeredIn: 'terminal',
            answers: [{ question: 'Which layout?', selected: ['Table'] }],
          },
        }),
      },
      {
        name: 'question-closed-expired',
        body: IosNeedsYouScenarios.closedBody({
          message:
            'This permission ask has expired and can no longer be answered.',
          closed: { outcome: 'withdrawn', answeredIn: null },
        }),
      },
    ];
  }

  private static closedBody(
    props: Pick<ClosedScenario['body'], 'message' | 'closed'>,
  ): ClosedScenario['body'] {
    return {
      statusCode: 409,
      code: 'QUESTION_CLOSED',
      error: 'Conflict',
      ...props,
    };
  }

  private static majorBreak(): NeedsYouItem {
    return {
      id: 'b0000000-0000-4000-8000-000000000001',
      kind: 'major_break',
      workflow: {
        repository: 'acme/lps-api',
        name: 'Deploy to staging',
        branch: 'main',
        runNumber: 41,
        runUrl: 'https://github.com/acme/lps-api/actions/runs/41',
      },
      openedAt: '2026-11-27T08:55:00.000Z',
      resolvedAt: null,
    };
  }

  private static mention(): NeedsYouItem {
    return {
      id: 'b0000000-0000-4000-8000-000000000002',
      kind: 'mention',
      mention: {
        provider: 'github',
        externalId: 'IC_kwDOExample1',
        author: 'Grace Example',
        excerpt: 'Could you review the cart change before Friday?',
        url: 'https://github.com/acme-widgets/storefront/issues/3#issuecomment-1',
        subject: 'acme-widgets/storefront#3 Fix the cart',
        urgency: 3,
      },
      openedAt: '2026-11-27T03:45:00.000-05:00',
      resolvedAt: null,
    };
  }

  private static artifactToLookAt(): NeedsYouItem {
    return {
      id: 'b0000000-0000-4000-8000-000000000003',
      kind: 'artifact_to_look_at',
      artifactId: 'f0000000-0000-4000-8000-000000000001',
      title: 'Benches layout',
      thumbnailUrl: 'https://thumbnails.example.test/t/card.png',
      agentName: 'layout-bot',
      openedAt: '2026-11-27T08:30:00.000Z',
      resolvedAt: null,
    };
  }
}

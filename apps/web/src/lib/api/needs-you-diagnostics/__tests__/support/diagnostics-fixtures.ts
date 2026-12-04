import { needsYouDiagnosticsSchema } from '#lib/api/needs-you-diagnostics/needs-you-diagnostics-contracts.ts';

/** What Mission Control answers for `GET /needs-you/diagnostics`, with invented people and repositories. */
export class DiagnosticsFixtures {
  static body() {
    return {
      windowDays: 7,
      mentionThreshold: 0.7,
      majorBreakRecordingStartedAt: '2026-12-02T09:00:00.000Z',
      summary: {
        agentQuestions: { considered: 1, raised: 1 },
        mentions: { considered: 2, raised: 0 },
        majorBreaks: { considered: 0, raised: 0 },
      },
      candidates: DiagnosticsFixtures.candidates(),
      retired: DiagnosticsFixtures.retired(),
    };
  }

  static candidates() {
    return [
      {
        source: 'mention',
        id: '5d6b5b1c-0000-4c1a-9a51-2f1f6a3c0001',
        subject: 'acme-widgets/storefront#3 Fix the cart',
        url: 'https://github.com/acme-widgets/storefront/issues/3#issuecomment-1',
        decidedAt: '2026-12-04T11:05:00.000Z',
        outcome: 'not_raised',
        reason: {
          code: 'below_threshold',
          text: 'Judged 64% likely to need you, below the 70% threshold',
        },
        mention: {
          provider: 'github',
          author: 'grace-example',
          probability: 0.64,
          threshold: 0.7,
          fallbackReason: null,
          override: null,
        },
        settingsHref: '/settings/filtered-mentions',
      },
      {
        source: 'agent_question',
        id: '00000000-0000-4000-8000-0000000000c1',
        subject: 'Which database?',
        url: null,
        decidedAt: '2026-12-04T09:00:00.000Z',
        outcome: 'raised',
        reason: {
          code: 'open',
          text: 'Open: the agent is waiting on you',
        },
        agent: { reporterName: 'octo-dev', harness: 'claude-code' },
      },
    ];
  }

  static retired() {
    return [
      {
        kind: 'review_requests',
        label: 'Review requests',
        count: 3,
        reason: 'Not a Needs you kind since #480',
        link: { label: 'GitHub page', href: '/github' },
      },
      {
        kind: 'orphaned_objectives',
        label: 'Orphaned objectives',
        count: 1,
        reason: 'Not a Needs you kind since #480',
        link: { label: 'Objectives page', href: '/objectives' },
      },
    ];
  }

  static parsed() {
    return needsYouDiagnosticsSchema.parse(DiagnosticsFixtures.body());
  }
}

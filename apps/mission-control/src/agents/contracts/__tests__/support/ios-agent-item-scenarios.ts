import type { NeedsYouAsk } from '#src/agents/contracts/needs-you-ask.ts';
import type { AgentNeedsYouItem } from '#src/agents/contracts/needs-you-item.ts';
import { NeedsYouEvents } from '#src/push/__tests__/support/needs-you-events.ts';

const mockupsId = 'd0000000-0000-4000-8000-000000000001';
const reporterId = '2f0f6d1e-0000-4c1a-9a51-2f1f6a3c0099';

/** Realistic items of an agent waiting on a person, in each shape the listing returns them, with fixed ids and timestamps. */
export class IosAgentItemScenarios {
  static plainQuestion(): AgentNeedsYouItem {
    return IosAgentItemScenarios.agentItem({
      id: 'a0000000-0000-4000-8000-000000000001',
      question: {
        text: 'Which layout?',
        options: [{ label: 'Table', description: 'Dense' }, { label: 'Cards' }],
      },
      asks: [
        IosAgentItemScenarios.ask({
          questionId: 'c0000000-0000-4000-8000-000000000001',
          context: 'Two calls before I build the list.',
          links: { repository: 'acme/lps-api', pullRequest: '#34' },
          questions: [
            {
              question: 'Which layout?',
              header: 'Layout',
              multiSelect: false,
              options: [
                { label: 'Table', description: 'Dense', preview: 'a | b' },
                { label: 'Cards' },
              ],
              recommended: 'Table',
              keepDecision: true,
            },
          ],
        }),
      ],
    });
  }

  static permissionAsk(): AgentNeedsYouItem {
    return IosAgentItemScenarios.agentItem({
      id: 'a0000000-0000-4000-8000-000000000002',
      openedAt: '2026-11-27T09:40:00.000Z',
      question: { text: 'Allow Bash to run `pnpm test`?' },
      asks: [
        IosAgentItemScenarios.ask({
          questionId: 'c0000000-0000-4000-8000-000000000002',
          context: 'The agent wants to run a command.',
          openedAt: '2026-11-27T09:40:00.000Z',
          questions: [
            {
              question: 'Allow Bash to run this command?',
              header: 'Permission',
              multiSelect: false,
              options: [{ label: 'Allow once' }, { label: 'Deny' }],
            },
          ],
          permission: {
            tool: 'Bash',
            command: 'pnpm test',
            cwd: '/work/dash',
            reason: 'The command is not in the allow list.',
            expiresAt: '2026-11-27T09:55:00Z',
          },
        }),
      ],
    });
  }

  static multiSelectWithArtifacts(): AgentNeedsYouItem {
    return IosAgentItemScenarios.agentItem({
      id: 'a0000000-0000-4000-8000-000000000003',
      openedAt: '2026-11-27T09:50:00.000Z',
      question: { text: 'Which layouts should I build?' },
      asks: [
        IosAgentItemScenarios.ask({
          questionId: 'c0000000-0000-4000-8000-000000000003',
          context: 'I mocked up two layouts and need to know which to keep.',
          openedAt: '2026-11-27T09:50:00.000Z',
          actions: [
            {
              label: 'Open thread on #1085',
              url: 'https://github.com/acme/lps-api/issues/1085',
            },
          ],
          questions: [
            {
              question: 'Which layouts should I build?',
              header: 'Layouts',
              multiSelect: true,
              options: [
                {
                  label: 'Dense table',
                  variant: { artifactId: mockupsId, key: 'A' },
                },
                {
                  label: 'Grouped by bench',
                  variant: { artifactId: mockupsId, key: 'B' },
                },
                { label: 'Neither' },
              ],
              recommended: 'Dense table',
            },
            {
              question: 'Which color scheme?',
              header: 'Colors',
              multiSelect: false,
              options: [{ label: 'Light' }, { label: 'Dark' }],
            },
          ],
          artifacts: [IosAgentItemScenarios.mockups()],
        }),
      ],
    });
  }

  static withoutWhereSummaryAsks(): AgentNeedsYouItem {
    return NeedsYouEvents.item({
      id: 'a0000000-0000-4000-8000-000000000004',
      reportedBy: reporterId,
      openedAt: '2026-11-27T09:20:00.000Z',
      question: null,
      where: null,
      sessionSummary: null,
    });
  }

  static stoppedResponding(): AgentNeedsYouItem {
    return IosAgentItemScenarios.agentItem({
      id: 'a0000000-0000-4000-8000-000000000005',
      kind: 'stopped_responding',
      agentId: null,
      question: null,
      openedAt: '2026-11-27T09:10:00.000Z',
    });
  }

  private static agentItem(
    item: Partial<AgentNeedsYouItem> & { id: string },
  ): AgentNeedsYouItem {
    return NeedsYouEvents.item({
      reportedBy: reporterId,
      sessionId: 'session-1234567890',
      agentId: 'hooks-builder',
      where: {
        harness: 'claude-code',
        machine: 'studio-mini',
        benchId: 'studio-mini',
        reporterName: 'studio-mini',
        hue: 'teal',
      },
      sessionSummary: {
        text: 'Wiring the outbox relay into the hooks package.',
        shortText: 'Wiring the outbox relay',
      },
      openedAt: '2026-11-27T09:30:00.000Z',
      ...item,
    });
  }

  private static ask(props: Partial<NeedsYouAsk> & { questionId: string }) {
    return {
      context: 'Two calls before I build the list.',
      blocking: true,
      openedAt: '2026-11-27T09:29:30.000Z',
      questions: [
        {
          question: 'Which layout?',
          header: 'Layout',
          multiSelect: false,
          options: [{ label: 'Table' }, { label: 'Cards' }],
        },
      ],
      ...props,
    } satisfies NeedsYouAsk;
  }

  private static mockups() {
    return {
      artifactId: mockupsId,
      versionId: 'e0000000-0000-4000-8000-000000000003',
      title: 'Benches layout',
      kind: 'html' as const,
      widths: ['compact' as const, 'wide' as const],
      version: 3,
      versions: 3,
      openComments: 2,
      history: [
        {
          version: 2,
          versionId: 'e0000000-0000-4000-8000-000000000002',
          variants: [{ key: 'A', label: 'Dense table' }],
        },
        {
          version: 3,
          versionId: 'e0000000-0000-4000-8000-000000000003',
          variants: [
            { key: 'A', label: 'Dense table', description: 'Rows by bench' },
            { key: 'B', label: 'Grouped by bench' },
          ],
        },
      ],
      variants: [
        {
          key: 'A',
          label: 'Dense table',
          description: 'Rows by bench',
          thumbnails: {
            compact: 'https://thumbnails.example.test/t/A-compact.png',
            wide: 'https://thumbnails.example.test/t/A-wide.png',
          },
        },
        { key: 'B', label: 'Grouped by bench', thumbnails: {} },
      ],
    };
  }
}

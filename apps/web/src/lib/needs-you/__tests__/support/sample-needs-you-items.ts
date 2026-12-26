import type { NeedsYouAsk } from '#lib/needs-you/needs-you-ask-contracts.ts';
import type {
  AgentNeedsYouItem,
  ArtifactToLookAtNeedsYouItem,
  JiraDueNeedsYouItem,
  MajorBreakNeedsYouItem,
  MentionNeedsYouItem,
  NeedsYouItem,
  ObjectiveNeedsYouItem,
} from '#lib/needs-you/needs-you-contracts.ts';

const mockupsId = 'd0000000-0000-4000-8000-000000000001';

/** An open item that asks a question, opened at `openedAt`. */
export class SampleNeedsYouItems {
  static open(props: {
    id: string;
    openedAt: string;
    text?: string;
  }): AgentNeedsYouItem {
    return {
      id: props.id,
      reportedBy: '2f0f6d1e-0000-4c1a-9a51-2f1f6a3c0099',
      sessionId: 'session-1234567890',
      agentId: 'hooks-builder',
      kind: 'needs_input',
      question: { text: props.text ?? 'Which outbox path?' },
      where: {
        harness: 'claude-code',
        machine: 'studio-mini',
        benchId: 'studio-mini',
        reporterName: 'studio-mini',
        hue: 'teal',
      },
      sessionSummary: null,
      openedAt: new Date(props.openedAt),
      resolvedAt: null,
    };
  }

  /** An open item whose agent asked full questions through its mailbox, one per id in `questionIds`, newest first. */
  static question(props: {
    id: string;
    openedAt: string;
    questionIds?: string[];
    askedAt?: string;
    context?: string;
    links?: NeedsYouAsk['links'];
    actions?: NeedsYouAsk['actions'];
    questions?: NeedsYouAsk['questions'];
    sessionId?: string;
    reportedBy?: string;
    agentId?: string | null;
  }): AgentNeedsYouItem & { asks: NeedsYouAsk[] } {
    const base = SampleNeedsYouItems.open(props);
    return {
      ...base,
      sessionId: props.sessionId ?? base.sessionId,
      reportedBy: props.reportedBy ?? base.reportedBy,
      agentId: props.agentId === undefined ? base.agentId : props.agentId,
      asks: (props.questionIds ?? ['c0000000-0000-4000-8000-000000000001']).map(
        (questionId) => ({
          context: props.context ?? 'Two calls before I build the list.',
          links: props.links,
          actions: props.actions,
          questions: props.questions ?? [
            {
              question: 'Which layout?',
              header: 'Layout',
              multiSelect: false,
              options: [
                { label: 'Table', description: 'Dense', preview: 'a | b' },
                { label: 'Cards' },
              ],
              recommended: 'Table',
            },
          ],
          blocking: true,
          questionId,
          openedAt: new Date(props.askedAt ?? props.openedAt),
          mayAnswer: true,
        }),
      ),
    };
  }

  /** An open item whose agent asked which of two mockups to build, A for "Dense table" and B for "Grouped by bench", with "Dense table" recommended. Both thumbnails are rendered unless `thumbnails` leaves some out, and `wide` makes the artifact wide-only. */
  static questionWithArtifacts(props: {
    id: string;
    openedAt: string;
    wide?: boolean;
    thumbnails?: ('A' | 'B')[];
    version?: number;
    openComments?: number;
  }): AgentNeedsYouItem & { asks: NeedsYouAsk[] } {
    const item = SampleNeedsYouItems.question({
      id: props.id,
      openedAt: props.openedAt,
      questions: [SampleNeedsYouItems.mockupChoice()],
    });

    return {
      ...item,
      asks: item.asks.map((ask) => ({
        ...ask,
        artifacts: [SampleNeedsYouItems.mockups(props)],
      })),
    };
  }

  /** An open item for a session that stopped responding. */
  static stopped(props: { id: string; openedAt: string }): AgentNeedsYouItem {
    return {
      ...SampleNeedsYouItems.open(props),
      kind: 'stopped_responding',
      agentId: null,
      question: null,
    };
  }

  /** An open item for an objective setting that lost its node, titled `title` when given. */
  static orphaned(props: {
    id: string;
    openedAt: string;
    nodeId?: string;
    title?: string | null;
  }): ObjectiveNeedsYouItem {
    return {
      id: props.id,
      kind: 'orphaned_objective',
      objective: {
        nodeId: props.nodeId ?? 'initiative-1',
        title: props.title === undefined ? 'Ship the relay' : props.title,
      },
      openedAt: new Date(props.openedAt),
      resolvedAt: null,
    };
  }

  /** An open Jira issue due on `dueDate`. */
  static jiraDue(props: {
    id: string;
    openedAt: string;
    key?: string;
    dueDate: string;
  }): JiraDueNeedsYouItem {
    const key = props.key ?? 'DL-10';
    return {
      id: props.id,
      kind: 'jira_due_issue',
      issue: {
        key,
        summary: 'Draft the synthetic report',
        url: `https://example.atlassian.net/browse/${key}`,
        dueDate: props.dueDate,
      },
      openedAt: new Date(props.openedAt),
      resolvedAt: null,
    };
  }

  /** An open item for a workflow failing on its repository's default branch. */
  static majorBreak(props: {
    id: string;
    openedAt: string;
    repository?: string;
    workflow?: string;
    runNumber?: number;
  }): MajorBreakNeedsYouItem {
    const repository = props.repository ?? 'acme/lps-api';
    const runNumber = props.runNumber ?? 41;
    return {
      id: props.id,
      kind: 'major_break',
      workflow: {
        repository,
        name: props.workflow ?? 'Deploy to staging',
        branch: 'main',
        runNumber,
        runUrl: `https://github.com/${repository}/actions/runs/${String(runNumber)}`,
      },
      openedAt: new Date(props.openedAt),
      resolvedAt: null,
    };
  }

  /** An open mention of the person by `author`, with the urgency the classifier gave it. */
  static mention(props: {
    id: string;
    openedAt: string;
    author?: string;
    urgency?: number;
    excerpt?: string;
  }): MentionNeedsYouItem {
    return {
      id: props.id,
      kind: 'mention',
      mention: {
        provider: 'github',
        externalId: 'IC_kwDOExample1',
        author: props.author ?? 'Grace Example',
        excerpt:
          props.excerpt ?? 'Could you review the cart change before Friday?',
        url: 'https://github.com/acme-widgets/storefront/issues/3#issuecomment-1',
        subject: 'acme-widgets/storefront#3 Fix the cart',
        urgency: props.urgency ?? 3,
      },
      openedAt: new Date(props.openedAt),
      resolvedAt: null,
    };
  }

  /** An open card for an artifact an agent made for the person, with a thumbnail unless `thumbnailUrl` is `null`. */
  static artifactToLookAt(props: {
    id: string;
    openedAt: string;
    artifactId?: string;
    title?: string;
    thumbnailUrl?: string | null;
  }): ArtifactToLookAtNeedsYouItem {
    return {
      id: props.id,
      kind: 'artifact_to_look_at',
      artifactId: props.artifactId ?? 'f0000000-0000-4000-8000-000000000001',
      title: props.title ?? 'Benches layout',
      thumbnailUrl:
        props.thumbnailUrl === undefined
          ? 'https://thumbnails.example.test/t/card.png'
          : props.thumbnailUrl,
      agentName: 'layout-bot',
      openedAt: new Date(props.openedAt),
      resolvedAt: null,
    };
  }

  static resolved(item: NeedsYouItem): NeedsYouItem {
    return { ...item, resolvedAt: new Date('2026-11-27T12:30:00.000Z') };
  }

  private static mockupChoice(): NeedsYouAsk['questions'][number] {
    return {
      question: 'Which layout?',
      header: 'Layout',
      multiSelect: false,
      options: [
        { label: 'Dense table', variant: { artifactId: mockupsId, key: 'A' } },
        {
          label: 'Grouped by bench',
          variant: { artifactId: mockupsId, key: 'B' },
        },
        { label: 'Neither' },
      ],
      recommended: 'Dense table',
    };
  }

  private static mockups(props: {
    wide?: boolean;
    thumbnails?: ('A' | 'B')[];
    version?: number;
    openComments?: number;
  }): NonNullable<NeedsYouAsk['artifacts']>[number] {
    const width = props.wide === true ? 'wide' : 'compact';
    const rendered = props.thumbnails ?? ['A', 'B'];
    const variant = (key: 'A' | 'B', label: string) => ({
      key,
      label,
      thumbnails: Object.fromEntries(
        rendered.includes(key)
          ? [[width, `https://thumbnails.example.test/t/${key}-${width}.png`]]
          : [],
      ),
    });

    return {
      artifactId: mockupsId,
      versionId: `e0000000-0000-4000-8000-${String(props.version ?? 3).padStart(12, '0')}`,
      title: 'Benches layout',
      kind: 'html',
      widths: [width],
      version: props.version ?? 3,
      versions: props.version ?? 3,
      openComments: props.openComments ?? 2,
      variants: [variant('A', 'Dense table'), variant('B', 'Grouped by bench')],
    };
  }
}

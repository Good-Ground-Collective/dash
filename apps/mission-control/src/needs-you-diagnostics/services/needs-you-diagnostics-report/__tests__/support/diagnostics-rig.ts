import { InMemoryNeedsYouItems } from '#src/agents/__tests__/support/in-memory-needs-you-items.ts';
import type { MajorBreakDecision } from '#src/github-feed/contracts/major-break-decision/major-break-decision.ts';
import { InMemoryMajorBreakDecisions } from '#src/github-feed/repositories/major-break-decisions/__tests__/support/in-memory-major-break-decisions.ts';
import type { GithubWorkCounts } from '#src/github-feed/services/github-work-counts/github-work-counts.ts';
import { ClassificationRig } from '#src/mentions/__tests__/support/classification/classification-rig.ts';
import {
  ada,
  SyntheticMentions,
} from '#src/mentions/__tests__/support/synthetic-mentions.ts';
import type { NewMentionVerdict } from '#src/mentions/repositories/mention-verdicts/mention-verdict-repository.ts';
import { SourcedNeedsYouDiagnosticsReport } from '#src/needs-you-diagnostics/services/needs-you-diagnostics-report/needs-you-diagnostics-report.ts';
import type { OrphanedObjective } from '#src/objectives/contracts/orphan-resolution.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

export const reporter = '00000000-0000-4000-8000-0000000000b1';

export const orphan: OrphanedObjective = {
  id: 'initiative-1',
  kind: 'initiative',
  title: 'Retired plan',
  url: null,
  orphanedAt: '2026-12-01T10:00:00.000Z',
  kept: false,
  overlay: {
    parked: false,
    manualProgress: null,
    priority: null,
    dueDate: null,
  },
};

/** Every source of a Needs you diagnostics report in memory, for Ada. */
export class DiagnosticsRig {
  readonly items = new InMemoryNeedsYouItems();
  readonly mentions = new ClassificationRig();
  readonly decisions = new InMemoryMajorBreakDecisions();
  github: Awaited<ReturnType<GithubWorkCounts['since']>> = {
    reviewRequests: 0,
    failingOwnPullRequests: 0,
  };
  orphans: OrphanedObjective[] = [];
  readonly report = new SourcedNeedsYouDiagnosticsReport({
    items: this.items,
    verdicts: this.mentions.verdicts,
    decisions: this.decisions,
    github: { since: async () => this.github },
    orphans: { listFor: async () => this.orphans },
  });

  async ask(agentId: string | null, text: string): Promise<string> {
    const item = await this.items.open({
      reportedBy: reporter,
      sessionId: 'session-1',
      agentId,
      question: { text },
      kind: 'needs_input',
      workspaceId: foundingWorkspaceId,
    });
    if (item === null) throw new TypeError('The question was not opened');
    return item.id;
  }

  async judge(props: {
    externalId: string;
    verdict: NewMentionVerdict;
    subject?: string;
  }): Promise<string> {
    const stored = await this.mentions.collect(
      SyntheticMentions.github({
        externalId: props.externalId,
        subject: props.subject ?? 'acme-widgets/storefront#3 Fix the cart',
      }),
    );
    await this.mentions.verdicts.settle({
      mentionId: stored.id,
      verdict: props.verdict,
    });
    return stored.id;
  }

  async decide(decision: MajorBreakDecision, decidedAt: Date): Promise<void> {
    await this.decisions.record({
      workspaceId: foundingWorkspaceId,
      userId: ada.userId,
      connectionId: '10000000-0000-4000-8000-000000000001',
      decisions: [decision],
      decidedAt,
    });
  }

  static classified(props: {
    probability: number;
    decidedAt: Date;
  }): NewMentionVerdict {
    return {
      outcome: 'classified',
      actionableProbability: props.probability,
      urgencyScore: 2,
      urgency: 2,
      urgencyProbabilities: null,
      model: 'gpt-6-luna',
      decidedAt: props.decidedAt,
    };
  }
}

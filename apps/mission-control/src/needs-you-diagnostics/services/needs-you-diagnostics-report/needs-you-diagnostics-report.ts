import { z } from 'zod';

import type { NeedsYouItemRepository } from '#src/agents/repositories/needs-you-items/needs-you-item-repository.ts';
import type { MajorBreakDecisionRepository } from '#src/github-feed/repositories/major-break-decisions/major-break-decision-repository.ts';
import type { GithubWorkCounts } from '#src/github-feed/services/github-work-counts/github-work-counts.ts';
import { mentionClassificationLimits } from '#src/mentions/definitions/mention-classification-limits/mention-classification-limits.ts';
import type { MentionVerdictRepository } from '#src/mentions/repositories/mention-verdicts/mention-verdict-repository.ts';
import type {
  NeedsYouCandidate,
  NeedsYouDiagnostics,
} from '#src/needs-you-diagnostics/contracts/needs-you-diagnostics.ts';
import {
  diagnosticsWindowDays,
  diagnosticsWindowMilliseconds,
} from '#src/needs-you-diagnostics/definitions/diagnostics-window/diagnostics-window.ts';
import { AgentQuestionCandidates } from '#src/needs-you-diagnostics/services/agent-question-candidates/agent-question-candidates.ts';
import { MajorBreakCandidates } from '#src/needs-you-diagnostics/services/major-break-candidates/major-break-candidates.ts';
import { MentionCandidates } from '#src/needs-you-diagnostics/services/mention-candidates/mention-candidates.ts';
import { RetiredKinds } from '#src/needs-you-diagnostics/services/retired-kinds/retired-kinds.ts';
import type { ObjectiveOrphanRepository } from '#src/objectives/repositories/objective-orphans/objective-orphan-repository.ts';

/** The most mentions one report considers. */
const mentionLimit = 200;

const sourcedNeedsYouDiagnosticsReportPropsSchema = z.object({
  items:
    z.custom<
      Pick<NeedsYouItemRepository, 'agentQuestionsSince' | 'retiredSince'>
    >(),
  verdicts: z.custom<Pick<MentionVerdictRepository, 'decidedSince'>>(),
  decisions:
    z.custom<Pick<MajorBreakDecisionRepository, 'since' | 'firstDecidedAt'>>(),
  github: z.custom<GithubWorkCounts>(),
  orphans: z.custom<Pick<ObjectiveOrphanRepository, 'listFor'>>(),
});

export interface NeedsYouDiagnosticsReport {
  /** Every candidate Dash considered for the person over the last 7 days, newest decision first, what it decided about each and why, with how many of each kind Needs you no longer raises were read. Agent questions and lost agents are the workspace's, failing default-branch workflows and GitHub work are those of the workspace's connections, and orphaned objectives are the workspace's. Mentions are those read in the workspace. Reads nothing that can change what Needs you holds. */
  report(props: {
    userId: string;
    workspaceId: string;
    now: Date;
  }): Promise<NeedsYouDiagnostics>;
}

/** Gathers what each Needs you source considered, through the repositories of the modules that own them. */
export class SourcedNeedsYouDiagnosticsReport implements NeedsYouDiagnosticsReport {
  private readonly items: Pick<
    NeedsYouItemRepository,
    'agentQuestionsSince' | 'retiredSince'
  >;
  private readonly verdicts: Pick<MentionVerdictRepository, 'decidedSince'>;
  private readonly decisions: Pick<
    MajorBreakDecisionRepository,
    'since' | 'firstDecidedAt'
  >;
  private readonly github: GithubWorkCounts;
  private readonly orphans: Pick<ObjectiveOrphanRepository, 'listFor'>;

  constructor(
    props: z.input<typeof sourcedNeedsYouDiagnosticsReportPropsSchema>,
  ) {
    const parsed = sourcedNeedsYouDiagnosticsReportPropsSchema.parse(props);
    this.items = parsed.items;
    this.verdicts = parsed.verdicts;
    this.decisions = parsed.decisions;
    this.github = parsed.github;
    this.orphans = parsed.orphans;
  }

  async report(props: {
    userId: string;
    workspaceId: string;
    now: Date;
  }): Promise<NeedsYouDiagnostics> {
    const { userId, workspaceId } = props;
    const since = new Date(props.now.getTime() - diagnosticsWindowMilliseconds);
    const [
      questions,
      judged,
      decided,
      recordingStartedAt,
      retired,
      github,
      orphans,
    ] = await Promise.all([
      this.items.agentQuestionsSince({ workspaceId, since }),
      this.verdicts.decidedSince({
        userId,
        workspaceId,
        since,
        limit: mentionLimit,
      }),
      this.decisions.since({ userId, workspaceId, since }),
      this.decisions.firstDecidedAt({ userId, workspaceId }),
      this.items.retiredSince({ userId, workspaceId, since }),
      this.github.since({ userId, workspaceId, since }),
      this.orphans.listFor({ workspaceId }),
    ]);

    const agentQuestions = AgentQuestionCandidates.of(questions);
    const mentions = MentionCandidates.of(judged);
    const majorBreaks = MajorBreakCandidates.of(decided);

    return {
      windowDays: diagnosticsWindowDays,
      mentionThreshold: mentionClassificationLimits.actionableThreshold,
      majorBreakRecordingStartedAt: recordingStartedAt?.toISOString() ?? null,
      summary: {
        agentQuestions:
          SourcedNeedsYouDiagnosticsReport.summary(agentQuestions),
        mentions: SourcedNeedsYouDiagnosticsReport.summary(mentions),
        majorBreaks: SourcedNeedsYouDiagnosticsReport.summary(majorBreaks),
      },
      candidates: [...agentQuestions, ...mentions, ...majorBreaks].toSorted(
        (a, b) =>
          b.decidedAt.localeCompare(a.decidedAt) || a.id.localeCompare(b.id),
      ),
      retired: RetiredKinds.of({
        reviewRequests: github.reviewRequests,
        failingOwnPullRequests: github.failingOwnPullRequests,
        lostAgents: retired.lostAgents,
        jiraDue: retired.jiraDue,
        orphanedObjectives: orphans.length,
      }),
    };
  }

  private static summary(candidates: readonly NeedsYouCandidate[]) {
    return {
      considered: candidates.length,
      raised: candidates.filter(({ outcome }) => outcome === 'raised').length,
    };
  }
}

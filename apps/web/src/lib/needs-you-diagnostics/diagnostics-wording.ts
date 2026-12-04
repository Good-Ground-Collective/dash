import type {
  MentionCandidate,
  NeedsYouCandidate,
  NeedsYouDiagnostics,
  RetiredKind,
  SourceSummary,
} from '#lib/api/needs-you-diagnostics/needs-you-diagnostics-contracts.ts';
import { MentionWording } from '#lib/mentions/mention-wording.ts';

const decidedFormat = new Intl.DateTimeFormat('en', {
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
});

const fallbacks = {
  not_configured: 'Dash has no OpenAI key',
  budget_reached: 'the monthly budget was used up',
  failed: 'the model call failed; Dash retries a few times before giving up',
} as const;

/** How the Needs you diagnostics page words what Dash considered: the summary, each candidate's detail and where the kinds Needs you no longer raises live now. */
export class DiagnosticsWording {
  static sourceLabel(candidate: NeedsYouCandidate): string {
    if (candidate.source === 'agent_question') return 'Agent question';
    if (candidate.source === 'mention') return 'Mention';
    return 'Major break';
  }

  static outcomeLabel(candidate: NeedsYouCandidate): 'Raised' | 'Not raised' {
    return candidate.outcome === 'raised' ? 'Raised' : 'Not raised';
  }

  /** “Nothing considered” is kept apart from “4 considered, 0 raised”. */
  static summaryReadout(summary: SourceSummary): string {
    if (summary.considered === 0) return 'Nothing considered';
    return `${String(summary.considered)} considered, ${String(summary.raised)} raised`;
  }

  static intro(diagnostics: NeedsYouDiagnostics): string {
    return `Everything Dash considered for Needs you in the last ${String(diagnostics.windowDays)} days, newest first, with whether it was raised and why. Nothing here changes what Needs you shows.`;
  }

  /** What an empty list means: nothing reached any source, as against candidates that all fell short, which the rows then explain. */
  static emptyNotice(diagnostics: NeedsYouDiagnostics): string {
    return `Nothing was considered in the last ${String(diagnostics.windowDays)} days: no agent question, mention or failing default-branch workflow reached Needs you.`;
  }

  /** When Dash began keeping major break decisions, since it does not keep the runs it turned away from before then. */
  static recordingNotice(startedAt: Date | null): string {
    if (startedAt === null) {
      return 'Recording started with this release; earlier decisions aren’t shown.';
    }
    return `Major break decisions have been recorded since ${decidedFormat.format(startedAt)}; earlier decisions aren’t shown.`;
  }

  static decided(candidate: NeedsYouCandidate): string {
    return decidedFormat.format(candidate.decidedAt);
  }

  /** A mention's probability against the threshold, or why it was not judged, with the person’s choice when they made one. */
  static mentionDetail(candidate: MentionCandidate): string {
    const { mention } = candidate;
    const verdict =
      mention.probability === null
        ? `Not judged: ${fallbacks[mention.fallbackReason ?? 'failed']}`
        : `Probability ${DiagnosticsWording.probability({ probability: mention.probability, threshold: mention.threshold })} · threshold ${DiagnosticsWording.percent(mention.threshold)}`;
    if (mention.override === null) return verdict;
    return `${verdict} · you chose ${mention.override === 'show' ? 'Show anyway' : 'Hide'}`;
  }

  /** The link out to the candidate on its provider, or `null` when it has none. */
  static externalLink(candidate: NeedsYouCandidate): string | null {
    if (candidate.url === null) return null;
    if (candidate.source === 'mention') {
      return MentionWording.link(candidate.mention.provider);
    }
    return 'Open run on GitHub';
  }

  static retiredCount(kind: RetiredKind, windowDays: number): string {
    if (kind.kind === 'orphaned_objectives') {
      return `${String(kind.count)} now`;
    }
    return `${String(kind.count)} in ${String(windowDays)} days`;
  }

  static unavailable(): string {
    return 'Needs you diagnostics could not be loaded. Try again in a moment.';
  }

  /** Rounded to a whole percent, but never as much as the threshold when below it. */
  private static probability(props: {
    probability: number;
    threshold: number;
  }): string {
    const rounded = Math.round(props.probability * 100);
    const shown =
      props.probability < props.threshold
        ? Math.min(rounded, Math.ceil(props.threshold * 100) - 1)
        : rounded;
    return `${String(shown)}%`;
  }

  private static percent(probability: number): string {
    return `${String(Math.round(probability * 100))}%`;
  }
}

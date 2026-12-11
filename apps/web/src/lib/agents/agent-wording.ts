import type {
  AgentActivity,
  AgentLiveness,
  AgentStatus,
} from '#lib/agents/agent-session-contracts.ts';
import { QuestionWording } from '#lib/questions/question-wording.ts';
import type { NeedsYouAsk } from '#lib/needs-you/needs-you-ask-contracts.ts';
import type { knownHarnesses } from '@good-ground-collective/agentic-communication-standards';
import { QuestionMarkdown } from '#lib/questions/question-markdown.ts';

export type AgentTone = 'ok' | 'warn' | 'bad' | 'muted';

/** The one status chip a row shows, and the quiet text beside it, if any. */
export interface AgentStateChip {
  label: string;
  tone: AgentTone;
  hint: string | null;
  note: string | null;
}

const statusLabels = {
  working: 'working',
  waiting: 'waiting',
  question: 'asking',
  blocked: 'blocked',
  complete: 'done',
  failed: 'failed',
  error: 'errored',
} satisfies Record<AgentStatus, string>;

const statusTones = {
  working: 'ok',
  waiting: 'muted',
  question: 'warn',
  blocked: 'warn',
  complete: 'muted',
  failed: 'bad',
  error: 'bad',
} satisfies Record<AgentStatus, AgentTone>;

const harnessLabels = {
  'claude-code': 'Claude Code',
  codex: 'Codex',
} satisfies Record<(typeof knownHarnesses)[number], string>;

/** The words and tones the Agents page uses for what agents report. */
export class AgentWording {
  static readonly STALE_AFTER_MINUTES = 10;
  static readonly LOST_AFTER_MINUTES = 30;
  static readonly WAITING_STALE_AFTER_MINUTES = 30;
  static readonly WAITING_LOST_AFTER_MINUTES = 120;

  /** Lowercase, so counts read “12 working, 3 done”. */
  static statusLabel(status: AgentStatus): string {
    return statusLabels[status];
  }

  /** “Working”, “Asking”, “Done”. */
  static statusPill(status: AgentStatus): string {
    const label = statusLabels[status];
    return `${label.charAt(0).toUpperCase()}${label.slice(1)}`;
  }

  static statusTone(status: AgentStatus): AgentTone {
    return statusTones[status];
  }

  /**
   * A silent agent shows only “Stale” or “Lost”: its last status is stale news, so it is
   * quiet text (“last seen working”), never a second chip.
   */
  static stateChip(
    status: AgentStatus | null,
    liveness: AgentLiveness,
  ): AgentStateChip {
    const flag = AgentWording.livenessPill(liveness);
    if (flag !== null) {
      return {
        label: flag,
        tone: AgentWording.livenessTone(liveness),
        hint: AgentWording.livenessHint(liveness, status),
        note:
          status === null
            ? null
            : `last seen ${AgentWording.statusLabel(status)}`,
      };
    }
    if (status === null) {
      return {
        label: 'Subagents only',
        tone: 'muted',
        hint: null,
        note: null,
      };
    }
    return {
      label: AgentWording.statusPill(status),
      tone: AgentWording.statusTone(status),
      hint: null,
      note: null,
    };
  }

  /** `null` while the agent is reporting. */
  static livenessPill(liveness: AgentLiveness): string | null {
    if (liveness === 'live') return null;
    return liveness === 'stale' ? 'Stale' : 'Lost';
  }

  static livenessTone(liveness: AgentLiveness): AgentTone {
    return liveness === 'lost' ? 'bad' : 'warn';
  }

  /** Why the watchdog flagged it, for the pill's tooltip. */
  static livenessHint(
    liveness: AgentLiveness,
    status: AgentStatus | null,
  ): string | null {
    if (liveness === 'live') return null;
    const waiting = status === 'waiting';
    const minutes =
      liveness === 'stale'
        ? waiting
          ? AgentWording.WAITING_STALE_AFTER_MINUTES
          : AgentWording.STALE_AFTER_MINUTES
        : waiting
          ? AgentWording.WAITING_LOST_AFTER_MINUTES
          : AgentWording.LOST_AFTER_MINUTES;
    return `${waiting ? 'Waiting' : 'Working'}, but silent for over ${AgentWording.duration(minutes)}`;
  }

  /** “30 minutes”, “2 hours”: whole hours from two hours up. */
  static duration(minutes: number): string {
    return minutes >= 120 ? `${minutes / 60} hours` : `${minutes} minutes`;
  }

  /** “Asks: Which layout?”, the first question the agent put. */
  static asking(ask: NeedsYouAsk): string {
    return `Asks: ${QuestionMarkdown.summary(ask.questions[0]?.question ?? '')}`;
  }

  /** “2 questions · asked 4m ago”. */
  static askedLine(props: {
    count: number;
    openedAt: Date;
    now: Date;
  }): string {
    const { count } = props;
    const questions = `${count} ${count === 1 ? 'question' : 'questions'}`;
    return `${questions} · ${QuestionWording.asked(props)}`;
  }

  /** What an orchestrator that is still working says while it waits on an answer. */
  static stillWorking(subagents: number): string {
    if (subagents === 0) return 'Still working';
    return `Still working · ${subagents} ${subagents === 1 ? 'subagent' : 'subagents'}`;
  }

  /** What failed, as the agent reported it. */
  static errorText(activity: AgentActivity): string | null {
    if (activity.error === null) return null;
    return `${activity.error.kind}: ${activity.error.message}`;
  }

  /** “Claude Code”, “Codex”; a harness Dash has no name for shows as it reports itself. */
  static harnessLabel(harness: string): string {
    return AgentWording.isHarnessLabelKey(harness)
      ? harnessLabels[harness]
      : harness;
  }

  /** The repository and branch it works in, else its directory, else its machine. `null` when it reported none. */
  static where(activity: AgentActivity | null): string | null {
    if (activity === null) return null;
    const { workspace } = activity;
    const repository = [workspace?.repository, workspace?.branch]
      .filter((part) => part !== undefined)
      .join(' · ');
    return (
      [repository, workspace?.directory, activity.machine].find(
        (place) => place !== undefined && place !== null && place !== '',
      ) ?? null
    );
  }

  private static isHarnessLabelKey(
    harness: string,
  ): harness is keyof typeof harnessLabels {
    return Object.hasOwn(harnessLabels, harness);
  }
}

import type { MissionReadinessCheck } from '#lib/api/objective-missions/objective-mission-contracts.ts';
import type { AgentTone } from '#lib/agents/agent-wording.ts';

type CheckStatus = MissionReadinessCheck['status'];
type CheckId = MissionReadinessCheck['id'];

const pills = {
  pass: { label: 'Ready', tone: 'ok' },
  warn: { label: 'Warning', tone: 'warn' },
  fail: { label: 'Blocked', tone: 'bad' },
} satisfies Record<CheckStatus, { label: string; tone: AgentTone }>;

const passed = {
  breakdown: 'Broken down into tickets with no cycles',
  github: 'The agent’s GitHub identity can push',
  bench: 'The bench is online with room for the mission',
  host: 'No work here is marked for a Mac host',
  claude: 'The Claude token has room left',
} satisfies Record<CheckId, string>;

const resetTime = /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z/gu;

/** Where the setting that fixes a failed check lives. */
export interface ReadinessFix {
  label: string;
  href: string;
  external: boolean;
}

/** The Start mission sheet's words. */
export class MissionStartWording {
  static readonly TRIGGER = 'Start mission';
  static readonly PREPARE = 'Prepare in chat';
  static readonly HOST_PILL = 'Host';
  static readonly HOST_SWITCH = 'Run on Mac';
  static readonly HOST_SWITCH_NAME = 'Run on Mac, outside a container';

  static heading(title: string): string {
    return `Start a mission on “${title}”`;
  }

  static eyebrow(props: {
    kind: 'initiative' | 'epic';
    initiativeTitle: string | null;
  }): string {
    if (props.kind === 'initiative') return 'Initiative';
    return props.initiativeTitle === null
      ? 'Epic'
      : `Epic · ${props.initiativeTitle}`;
  }

  static pill(status: CheckStatus): { label: string; tone: AgentTone } {
    return pills[status];
  }

  /** The check's own detail, with each reset instant written on the viewer's clock. */
  static checkText(
    check: MissionReadinessCheck,
    timeZone: string | undefined,
  ): string {
    if (check.detail === null) return passed[check.id];
    const clock = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hour: 'numeric',
      minute: '2-digit',
    });
    return check.detail.replace(resetTime, (instant) =>
      clock.format(new Date(instant)),
    );
  }

  static fix(props: {
    check: CheckId;
    agentId: string;
    trackerUrl: string;
    provider: string;
    benchUnassigned: boolean;
  }): ReadinessFix {
    const agent = `/settings/agents/${encodeURIComponent(props.agentId)}`;
    const benchFix = props.benchUnassigned
      ? { label: 'Agent settings', href: agent, external: false }
      : { label: 'Task settings', href: '/settings/tasks', external: false };
    const fixes = {
      breakdown: {
        label: props.provider === 'jira' ? 'Open in Jira' : 'Open on GitHub',
        href: props.trackerUrl,
        external: true,
      },
      github: { label: 'Agent settings', href: agent, external: false },
      bench: benchFix,
      host: benchFix,
      claude: { label: 'Claude tokens', href: agent, external: false },
    } satisfies Record<CheckId, ReadinessFix>;
    return fixes[props.check];
  }
}

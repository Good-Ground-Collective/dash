import { z } from 'zod';
import {
  type MissionReadinessCheck,
  type MissionReadinessCheckId,
  missionReadinessCheckIds,
} from '#lib/api/objective-missions/objective-mission-contracts.ts';
import type { AgentTone } from '#lib/agents/agent-wording.ts';

type CheckStatus = MissionReadinessCheck['status'];

const knownCheckSchema = z.enum(missionReadinessCheckIds);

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
  jira: 'The agent can work in Jira',
} satisfies Record<MissionReadinessCheckId, string>;

const checkNames = {
  breakdown: 'Tickets',
  github: 'GitHub',
  bench: 'Bench',
  host: 'Mac host',
  claude: 'Claude token',
  jira: 'Jira',
} satisfies Record<MissionReadinessCheckId, string>;

const resetTime = /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z/gu;

/** Where the setting that fixes a failed check lives. */
export interface ReadinessFix {
  label: string;
  href: string;
  external: boolean;
  /** Whether a warning is something to fix there too. */
  onWarning: boolean;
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

  /**
   * The check's own detail, with each reset instant written on the viewer's clock. A known check
   * with none says what it passed, or only its name when it warns or fails. One this sheet doesn't
   * know is named by its id in plain words.
   */
  static checkText(
    check: MissionReadinessCheck,
    timeZone: string | undefined,
  ): string {
    if (!check.detail) return MissionStartWording.undetailed(check);
    const clock = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hour: 'numeric',
      minute: '2-digit',
    });
    return check.detail.replace(resetTime, (instant) =>
      clock.format(new Date(instant)),
    );
  }

  /** `null` for a check this sheet doesn't know. */
  static fix(props: {
    check: string;
    agentId: string;
    trackerUrl: string;
    provider: string;
    benchUnassigned: boolean;
  }): ReadinessFix | null {
    const known = knownCheckSchema.safeParse(props.check);
    if (!known.success) return null;

    const agent = `/settings/agents/${encodeURIComponent(props.agentId)}`;
    const inDash = (label: string, href: string): ReadinessFix => ({
      label,
      href,
      external: false,
      onWarning: false,
    });
    const benchFix = props.benchUnassigned
      ? inDash('Agent settings', agent)
      : inDash('Task settings', '/settings/tasks');
    const fixes = {
      breakdown: {
        label: props.provider === 'jira' ? 'Open in Jira' : 'Open on GitHub',
        href: props.trackerUrl,
        external: true,
        onWarning: false,
      },
      github: inDash('Agent settings', agent),
      bench: benchFix,
      host: benchFix,
      claude: inDash('Claude tokens', agent),
      jira: {
        ...inDash('Jira settings', '/settings/integrations/jira'),
        onWarning: true,
      },
    } satisfies Record<MissionReadinessCheckId, ReadinessFix>;
    return fixes[known.data];
  }

  private static undetailed({ id, status }: MissionReadinessCheck): string {
    const known = knownCheckSchema.safeParse(id);
    if (known.success) {
      return status === 'pass' ? passed[known.data] : checkNames[known.data];
    }
    const words = id.replace(/[-_\s]+/gu, ' ').trim();
    return words === ''
      ? 'Unnamed check'
      : words.charAt(0).toUpperCase() + words.slice(1);
  }
}

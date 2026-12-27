import type { MissionControlError } from '#lib/api/mission-control-error.ts';
import type { PillState } from '#lib/connections/connection-states.ts';
import { RelativeTime } from '#lib/github-feed/relative-time.ts';

const refusals = new Map([
  ['JIRA_ADMIN_REQUIRED', 'Needs Jira admin'],
  ['JIRA_CREDENTIALS_REJECTED', 'Credentials rejected'],
]);

/** What a webhook row says about its deliveries. */
export class WebhookStates {
  static receiving(): PillState {
    return { label: 'Receiving', tone: 'ok' };
  }

  static noDeliveries(): PillState {
    return { label: 'No deliveries yet', tone: 'neutral' };
  }

  static notRegistered(): PillState {
    return { label: 'Not registered', tone: 'neutral' };
  }

  /** The pill for a read or a change that failed; `null` is one Mission Control never answered. */
  static refusal(error: MissionControlError | null): PillState {
    if (error?.status === 401) return { label: 'Signed out', tone: 'warn' };
    return { label: refusals.get(error?.code ?? '') ?? 'Failed', tone: 'warn' };
  }

  static lastDelivery(at: string, now: Date = new Date()): string {
    return `Last delivery ${RelativeTime.since(new Date(at), now)}`;
  }
}

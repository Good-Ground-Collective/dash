import type { AgentQuestion } from '@good-ground-collective/agentic-communication-standards';

/** A permission ask: an `agent.question` carrying a `permission` block, which Dash answers with Allow once or Deny and never with a standing grant. */
export class PermissionAsk {
  static readonly ALLOW_LABEL = 'Allow once';
  static readonly DENY_LABEL = 'Deny';

  /** The longest an ask may be answerable after it was emitted, in milliseconds. A sender gives 15 minutes; the extra minute absorbs clock skew between a bench and Mission Control. */
  static readonly MAX_LIFETIME_MS = 16 * 60 * 1000;

  /** Whether the question has exactly one question with exactly the options "Allow once" and "Deny". */
  static hasOnlyAllowAndDeny(payload: AgentQuestion['payload']): boolean {
    const [only, ...rest] = payload.questions;
    if (only === undefined || rest.length > 0 || only.options.length !== 2) {
      return false;
    }
    const labels = only.options.map(({ label }) => label);
    return (
      labels.includes(PermissionAsk.ALLOW_LABEL) &&
      labels.includes(PermissionAsk.DENY_LABEL)
    );
  }

  /** Whether `expiresAt` is after the envelope's `emittedAt` and no more than `MAX_LIFETIME_MS` after it. `emittedAt` is trusted on purpose, and Mission Control's own clock is not used for the bound, because this check runs again when stored messages are re-parsed and so must not depend on the time. An ask that has already lapsed is refused at answer time as expired. */
  static expiresWithinLifetime(message: AgentQuestion): boolean {
    const { permission } = message.payload;
    if (permission === undefined) {
      return true;
    }
    const lifetime =
      Date.parse(permission.expiresAt) - Date.parse(message.emittedAt);
    return lifetime > 0 && lifetime <= PermissionAsk.MAX_LIFETIME_MS;
  }

  /** Whether the ask can no longer be answered at `now`. A question with no permission block never expires. */
  static hasExpired(message: AgentQuestion, now: Date): boolean {
    const { permission } = message.payload;
    return (
      permission !== undefined &&
      now.getTime() > Date.parse(permission.expiresAt)
    );
  }
}

import type {
  ApiKeyScope,
  ApiKeySummary,
  ServiceAccount,
  ServiceAccountKind,
} from '#lib/api/service-account-contracts.ts';
import { LastUsedWording } from '#lib/wording/last-used-wording.ts';
import { MissionControlErrorWording } from '#lib/wording/mission-control-error-wording.ts';

const scopeLabels = {
  'heartbeat:write': 'Heartbeats',
  'telemetry:write': 'Telemetry',
  'bench:harness-update': 'Harness, daemon and plugin updates',
  'bench:tasks': 'Research tasks',
  'artifact:serve': 'Artifact serving',
  'artifact:render': 'Artifact rendering',
} as const satisfies Record<ApiKeyScope, string>;

const scopeDescriptions = {
  'heartbeat:write': 'Report that an agent is alive.',
  'telemetry:write': 'Send usage and activity.',
  'bench:harness-update':
    'Run harness, bench daemon and Claude Code plugin updates on the bench.',
  'bench:tasks':
    'Run research tasks Dash queues, with a full agent and a shell.',
  'artifact:serve': 'Let the artifact origin ask which artifacts it may show.',
  'artifact:render':
    'Let the renderer take render jobs and report what it drew.',
} as const satisfies Record<ApiKeyScope, string>;

const kindLabels = {
  bench: 'Bench',
  agent: 'Agent',
  service: 'Service',
} as const satisfies Record<ServiceAccountKind, string>;

const lastUsed = new LastUsedWording();

const errors = new MissionControlErrorWording({
  messages: new Map([
    [
      'SESSION_NOT_FRESH',
      'Confirm it’s you with a passkey to change service accounts.',
    ],
    ['SERVICE_ACCOUNT_NOT_FOUND', 'That service account is already gone.'],
    ['API_KEY_NOT_FOUND', 'That key is already revoked.'],
    [
      'SERVICE_ACCOUNT_KIND_CHANGE_REFUSED',
      'Only a bench can become a service account. Create a new account for anything else.',
    ],
  ]),
});

/** What the service account page says about accounts, keys and errors. */
export interface ServiceAccountWording {
  scopeLabel(scope: ApiKeyScope): string;
  scopeDescription(scope: ApiKeyScope): string;
  /** “Bench · studio-mac”, “Agent · ci-reviewer” or “Service”. */
  identity(account: ServiceAccount): string;
  /** “Bench”, “Agent” or “Service”. */
  kindLabel(kind: ServiceAccountKind): string;
  /** The bench id or agent name, or `null` for a service, which has neither. */
  identifier(account: ServiceAccount): string | null;
  /** The latest use of any of the account's keys, or `null` if none was used. */
  lastUsed(account: ServiceAccount): Date | null;
  /** “Used 4 minutes ago”, or “Never used”. Within a minute it is “just now”. */
  used(lastUsedAt: Date | null, now: Date): string;
  /** “Never expires”, “Expires Feb 24, 2027” or “Expired”. */
  expiry(key: ApiKeySummary, now: Date): string;
  /** A key's visible start with an ellipsis, so it reads as a fragment. */
  start(key: ApiKeySummary): string;
  /** A sentence for the person, from Mission Control's error code or message. */
  explain(cause: unknown): string;
}

/** The page's wording in US English, with dates in UTC. */
export class EnglishServiceAccountWording implements ServiceAccountWording {
  scopeLabel(scope: ApiKeyScope): string {
    return scopeLabels[scope];
  }

  scopeDescription(scope: ApiKeyScope): string {
    return scopeDescriptions[scope];
  }

  identity(account: ServiceAccount): string {
    const identifier = this.identifier(account);
    const kind = this.kindLabel(account.kind);
    return identifier === null ? kind : `${kind} · ${identifier}`;
  }

  kindLabel(kind: ServiceAccountKind): string {
    return kindLabels[kind];
  }

  identifier(account: ServiceAccount): string | null {
    return account.benchId ?? account.agentName;
  }

  lastUsed(account: ServiceAccount): Date | null {
    const used = account.keys
      .map((key) => key.lastUsedAt?.getTime())
      .filter((time) => time !== undefined);
    return used.length === 0 ? null : new Date(Math.max(...used));
  }

  used(lastUsedAt: Date | null, now: Date): string {
    return lastUsed.used(lastUsedAt, now);
  }

  expiry(key: ApiKeySummary, now: Date): string {
    if (key.expiresAt === null) return 'Never expires';
    if (key.expiresAt.getTime() <= now.getTime()) return 'Expired';
    return `Expires ${lastUsed.date(key.expiresAt)}`;
  }

  start(key: ApiKeySummary): string {
    return key.start === null ? 'Key' : `${key.start}…`;
  }

  explain(cause: unknown): string {
    return errors.explain(cause);
  }
}

export const serviceAccountWording: ServiceAccountWording =
  new EnglishServiceAccountWording();

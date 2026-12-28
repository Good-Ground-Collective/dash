import type { AddServiceOutput } from '@good-ground-collective/agentic-communication-standards';

/** What became of a service request while a call waited. `unreadable` is a reply that breaks the contract, so it does not say whether the service started. */
export type ServiceOutcome =
  | { status: 'started'; host: string; port: number }
  | {
      status: 'refused';
      reason: string;
      issues: NonNullable<AddServiceOutput['issues']>;
    }
  | { status: 'queued' }
  | { status: 'unreadable' };

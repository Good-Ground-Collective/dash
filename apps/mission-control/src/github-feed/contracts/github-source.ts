import type { ReadBudgetReport } from '@dash/integrations-core';

import type { PassedWorkflow } from '#src/github-feed/contracts/major-break.ts';
import type {
  ConnectionKind,
  GithubRecords,
  GithubReleaseRead,
} from '#src/github-feed/contracts/github-records.ts';

/** A GitHub connection as a source reads it. `owned` ones carry their installation; `guest` ones are read with a personal token instead, which the source opens itself. `rateLimitedUntil` is when GitHub's budget for it is back, when a read found it spent. `failingRepositories` are the unarchived repositories, as `owner/name`, whose default branch was failing at the connection's last read. */
export interface GithubSyncTarget {
  connectionId: string;
  kind: ConnectionKind;
  installationId: string | null;
  account: { login: string; kind: 'organization' | 'user' };
  connectedBy: string | null;
  workspaceId: string;
  suspended: boolean;
  rateLimitedUntil: Date | null;
  failingRepositories: string[];
}

/** One read of a connection, for the person it was read for. */
export interface GithubSnapshot {
  viewerLogin: string;
  records: GithubRecords;
  releaseReads: GithubReleaseRead[];
  passedWorkflows: PassedWorkflow[];
  truncated: boolean;
  defaultBranchNotice?: string | null;
  cost?: ReadBudgetReport['cost'];
  readAgainAfter?: ReadBudgetReport['readAgainAfter'];
}

/**
 * Reads one kind of GitHub connection. Every source returns the same records, so the feed
 * never depends on whether a row came from an installation or a personal token.
 */
export interface GithubSource {
  readonly kind: ConnectionKind;
  read(target: GithubSyncTarget): Promise<GithubSnapshot>;
}

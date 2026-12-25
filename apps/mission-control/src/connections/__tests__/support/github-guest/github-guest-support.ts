import {
  GuestTokenRejectedError,
  type GuestTokenInspector,
  type InspectedGuestToken,
} from '@dash/integrations-core';

import type {
  GithubGuestRepository,
  NewGithubGuest,
  RecordedReviewAccess,
  StoredGithubGuest,
} from '#src/connections/repositories/github-guests/github-guest-repository.ts';

/** A token no real GitHub issued. */
export const fakeGuestToken = 'ghp_synthetic_wxyz';
export const fakeGuestOrganization = 'acme-widgets';

/** What GitHub says of `fakeGuestToken`: a classic token with repo and read:org that reaches the organization, expiring on the last day of 2026. */
export const fakeGuestInspection: InspectedGuestToken = {
  viewerLogin: 'ada-example',
  organization: {
    externalId: '4242',
    login: fakeGuestOrganization,
    url: `https://github.com/${fakeGuestOrganization}`,
  },
  fineGrained: false,
  extraScopes: [],
  readsPrivateRepositories: true,
  expiresAt: '2026-12-31T00:00:00.000Z',
};

interface RowOwner {
  userId: string;
}

/** Guest connections in memory, with the same rules as the database: one row for each person and organization, and a person removes only their own. */
export class InMemoryGithubGuestRepository implements GithubGuestRepository {
  readonly rows = new Map<string, StoredGithubGuest & RowOwner>();
  /** The workspace each saved connection was stored in. */
  readonly workspaces = new Map<string, string>();

  async save(props: NewGithubGuest): Promise<StoredGithubGuest | null> {
    const duplicate = [...this.rows.values()].some(
      (row) =>
        row.userId === props.connectedBy &&
        row.organization === props.organization,
    );
    if (duplicate) {
      return null;
    }
    this.workspaces.set(props.connectionId, props.workspaceId);
    const now = new Date().toISOString();
    const stored: StoredGithubGuest = {
      connectionId: props.connectionId,
      organization: props.organization,
      viewerLogin: props.viewerLogin,
      sealedToken: props.sealedToken,
      lastFour: props.lastFour,
      expiresAt: props.expiresAt?.toISOString() ?? null,
      reviewAccess: null,
      checkedAt: now,
      connectedAt: now,
    };
    this.rows.set(props.connectionId, { ...stored, userId: props.connectedBy });
    return stored;
  }

  async list(props: { userId: string }): Promise<StoredGithubGuest[]> {
    return [...this.rows.values()]
      .filter((row) => row.userId === props.userId)
      .sort((left, right) =>
        left.organization.localeCompare(right.organization),
      );
  }

  async find(props: {
    connectionId: string;
  }): Promise<StoredGithubGuest | null> {
    return this.rows.get(props.connectionId) ?? null;
  }

  async recordReviewAccess(props: {
    connectionId: string;
    access: RecordedReviewAccess;
    at: Date;
  }): Promise<boolean> {
    const row = this.rows.get(props.connectionId);
    if (row === undefined) {
      return false;
    }
    row.reviewAccess = props.access;
    return true;
  }

  async remove(props: {
    connectionId: string;
    userId: string;
  }): Promise<boolean> {
    return this.rows.get(props.connectionId)?.userId === props.userId
      ? this.rows.delete(props.connectionId)
      : false;
  }
}

/** Answers each token as `inspections` or `failures` says; a token it knows nothing about is rejected, as GitHub rejects an unknown one. */
export class FakeGuestTokenInspector implements GuestTokenInspector {
  readonly inspections = new Map<string, InspectedGuestToken>([
    [fakeGuestToken, fakeGuestInspection],
  ]);
  readonly failures = new Map<string, Error>();
  readonly inspected: { organization: string; token: string }[] = [];

  async inspect(props: {
    organization: string;
    token: string;
  }): Promise<InspectedGuestToken> {
    this.inspected.push(props);
    const failure = this.failures.get(props.token);
    if (failure !== undefined) {
      throw failure;
    }
    const inspection = this.inspections.get(props.token);
    if (inspection === undefined) {
      throw new GuestTokenRejectedError({ provider: 'github' });
    }
    return inspection;
  }
}

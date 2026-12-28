import {
  type InspectedProjectsToken,
  type Installation,
  type ProjectsTokenInspector,
  ProjectsTokenRejectedError,
} from '@dash/integrations-core';

import { acmeInstallation } from '#src/connections/__tests__/support/fake-connect-flow.ts';
import type {
  ProjectsTokenRepository,
  StoredProjectsToken,
} from '#src/connections/repositories/projects-tokens/projects-token-repository.ts';

/** Ada's personal account, where an installation of the app can be recorded with a Projects token. */
export const adaInstallation: Installation = {
  ...acmeInstallation,
  externalId: '77',
  url: 'https://github.com/settings/installations/77',
  account: {
    provider: 'github',
    externalId: '501',
    url: 'https://github.com/ada',
    login: 'ada',
    kind: 'user',
  },
};

/** A fake token no real provider issued. */
export const fakeToken = 'ghp_fakeProjectsToken0123456789';

/** What a classic token holding only the read scope looks like to its provider. */
export const readOnlyInspection: InspectedProjectsToken = {
  login: 'ada',
  kind: 'classic',
  scopes: ['read:project'],
  readScope: 'read:project',
  readsProjects: true,
  broaderScopes: [],
};

export class InMemoryProjectsTokenRepository implements ProjectsTokenRepository {
  readonly rows = new Map<string, StoredProjectsToken>();

  async save(props: {
    workspaceId: string;
    connectionId: string;
    sealedToken: string;
    lastFour: string;
    scopes: readonly string[];
  }): Promise<void> {
    const { connectionId, sealedToken, lastFour, scopes } = props;
    this.rows.set(connectionId, {
      connectionId,
      sealedToken,
      lastFour,
      scopes,
      updatedAt: new Date().toISOString(),
    });
  }

  async find(props: {
    connectionId: string;
  }): Promise<StoredProjectsToken | null> {
    return this.rows.get(props.connectionId) ?? null;
  }

  async findByConnection(props: {
    connectionId: string;
  }): Promise<StoredProjectsToken | null> {
    return this.find(props);
  }

  async remove(props: { connectionId: string }): Promise<boolean> {
    return this.rows.delete(props.connectionId);
  }
}

/** Answers each token as `inspections` says; a token it knows nothing about is rejected, as a provider rejects an unknown one. */
export class FakeProjectsTokenInspector implements ProjectsTokenInspector {
  readonly inspections = new Map<string, InspectedProjectsToken>([
    [fakeToken, readOnlyInspection],
  ]);
  readonly inspected: string[] = [];

  async inspect(props: { token: string }): Promise<InspectedProjectsToken> {
    this.inspected.push(props.token);
    const inspection = this.inspections.get(props.token);
    if (inspection === undefined) {
      throw new ProjectsTokenRejectedError({ provider: 'github' });
    }
    return inspection;
  }
}

import { expect } from 'vitest';
import { z } from 'zod';

import {
  adaId,
  ConnectionsHarness,
  graceId,
  graceWorkspaceId,
} from '#src/connections/__tests__/support/connections-harness.ts';
import { acmeInstallation } from '#src/connections/__tests__/support/fake-connect-flow.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

/** Harnesses where Ada owns the founding workspace and Grace another one. The test file stops them. */
export class TwoWorkspaces {
  readonly running: ConnectionsHarness[] = [];

  async harness(): Promise<ConnectionsHarness> {
    const harness = new ConnectionsHarness();
    this.running.push(harness);
    await harness.start();
    return harness;
  }

  /** A harness where Ada has authorized the app. */
  async linked(): Promise<ConnectionsHarness> {
    const harness = await this.harness();
    await harness.link({ userId: adaId });
    return harness;
  }

  /** A harness where Ada has authorized the app and also owns Grace's workspace, with the state `/connect` gave her in her own. */
  async linkedToBoth() {
    const harness = await this.linked();
    harness.join({
      userId: adaId,
      workspaceId: graceWorkspaceId,
      role: 'owner',
    });
    const app = await harness.start();
    const state = await harness.issuedState({
      userId: adaId,
      url: 'installUrl',
    });
    return { harness, app, state };
  }

  /** A harness where Grace is also a plain member of Ada's workspace, which holds acme, with her session there. */
  async joinedByGrace() {
    const harness = await this.harness();
    const acme = await TwoWorkspaces.connectInAdas(harness);
    harness.join({
      userId: graceId,
      workspaceId: foundingWorkspaceId,
      role: 'member',
    });
    return {
      harness,
      app: await harness.start(),
      connectionId: acme.id,
      headers: ConnectionsHarness.cookie(graceId, foundingWorkspaceId),
    };
  }

  /** A harness where Grace, a plain member of Ada's workspace with nothing linked, holds the state of the authorize URL `/accounts` gave her there. */
  async authorizingMember() {
    const harness = await this.harness();
    const there = { userId: graceId, workspaceId: foundingWorkspaceId };
    harness.join({ ...there, role: 'member' });
    const app = await harness.start();
    const accounts = await app.inject({
      url: '/integrations/github/accounts?returnTo=/setup/github',
      headers: ConnectionsHarness.cookie(there.userId, there.workspaceId),
    });
    const { authorizeUrl } = z
      .object({ status: z.literal('authorize'), authorizeUrl: z.url() })
      .parse(accounts.json());
    return { harness, app, state: ConnectionsHarness.stateOf(authorizeUrl) };
  }

  async stopAll(): Promise<void> {
    await Promise.all(
      this.running.splice(0).map(async (harness) => harness.stop()),
    );
  }

  /** Records installation 42 in the workspace, as `connectedBy` made it. */
  static async connectAcme(
    harness: ConnectionsHarness,
    props: { workspaceId: string; connectedBy: string },
  ) {
    return harness.connections.saveOwned({
      provider: 'github',
      installation: acmeInstallation,
      ...props,
    });
  }

  static async connectInGraces(harness: ConnectionsHarness) {
    return TwoWorkspaces.connectAcme(harness, {
      workspaceId: graceWorkspaceId,
      connectedBy: graceId,
    });
  }

  static async connectInAdas(harness: ConnectionsHarness) {
    return TwoWorkspaces.connectAcme(harness, {
      workspaceId: foundingWorkspaceId,
      connectedBy: adaId,
    });
  }

  /** The provider's return to `/setup` after installing 42, as `userId`, with their session in `workspaceId`. */
  static async install(props: {
    app: ZodFastifyInstance;
    userId?: string;
    workspaceId?: string;
    state?: string;
  }) {
    const state = props.state === undefined ? '' : `&state=${props.state}`;
    return props.app.inject({
      url: `/integrations/github/setup?installation_id=42&setup_action=install${state}`,
      headers: ConnectionsHarness.cookie(
        props.userId ?? adaId,
        props.workspaceId,
      ),
    });
  }

  /** Grace's return to `/callback` after authorizing, with her session in her own workspace. */
  static async authorize(props: {
    app: ZodFastifyInstance;
    state: string;
    installationId?: string;
  }) {
    const installation =
      props.installationId === undefined
        ? ''
        : `&installation_id=${props.installationId}`;
    return props.app.inject({
      url: `/integrations/github/callback?code=good&state=${props.state}${installation}`,
      headers: ConnectionsHarness.cookie(graceId),
    });
  }

  /** The callback was refused as `not-allowed`, and neither an account nor a connection is stored. */
  static expectNothingStored(props: {
    harness: ConnectionsHarness;
    response: Awaited<ReturnType<typeof TwoWorkspaces.authorize>>;
  }): void {
    const { harness, response } = props;
    expect(
      TwoWorkspaces.redirectQuery(response.headers.location),
    ).toMatchObject({ connect: 'error', reason: 'not-allowed' });
    expect(harness.linkedAccounts.rows.size).toBe(0);
    expect(harness.connections.owned.size).toBe(0);
  }

  /** Where a redirect sends the person, and what it tells them. */
  static redirectQuery(location: string | undefined) {
    const url = new URL(location ?? '');
    return Object.fromEntries(url.searchParams);
  }
}

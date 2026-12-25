import { afterEach, describe, expect, it } from 'vitest';

import type { PasskeyBrowser } from '#src/auth/__tests__/support/passkey-browser.ts';
import {
  PasskeyIdentity,
  passkeyWebOrigin,
} from '#src/auth/__tests__/support/passkey-identity.ts';
import { acmeInstallation } from '#src/connections/__tests__/support/fake-connect-flow.ts';
import { InMemoryConnectionRepository } from '#src/connections/__tests__/support/in-memory-connections.ts';
import {
  type SetupChecklistReport,
  setupChecklistSchema,
} from '#src/onboarding/contracts/setup-checklist.ts';
import { OnboardingModule } from '#src/onboarding/module.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { HttpServer } from '#src/platform/exposures/http/http-server.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';

const running: ZodFastifyInstance[] = [];

afterEach(async () => {
  await Promise.all(running.splice(0).map(async (app) => app.close()));
});

/** The onboarding module over Dash's real Better Auth, with connections in memory. */
class FreshAccount {
  readonly fixture = new PasskeyIdentity();
  readonly connections = new InMemoryConnectionRepository();
  /** Membership as the rows setup wrote hold it. */
  readonly workspaces: Pick<WorkspaceRepository, 'membership'> = {
    membership: async (props) =>
      this.fixture.tables.workspaceMember.some(
        (member) =>
          member.userId === props.userId &&
          member.workspaceId === props.workspaceId,
      )
        ? { ...props, role: 'owner', lastUsedAt: null }
        : null,
  };
  initiativeStored = false;
  private app: ZodFastifyInstance | undefined;

  async start(): Promise<ZodFastifyInstance> {
    this.app ??= await new HttpServer({
      config: {
        corsOrigins: [passkeyWebOrigin],
        environment: 'test',
        logLevel: 'silent',
      },
      modules: [
        new OnboardingModule({
          identity: this.fixture.identity,
          workspaces: this.workspaces,
          connections: this.connections,
          initiatives: { anyInitiative: async () => this.initiativeStored },
        }),
      ],
    }).build();
    running.push(this.app);
    return this.app;
  }

  async checklist(browser: PasskeyBrowser): Promise<SetupChecklistReport> {
    const response = await (
      await this.start()
    ).inject({
      url: '/onboarding/checklist',
      headers: { cookie: browser.cookieHeader() },
    });
    return setupChecklistSchema.parse(response.json());
  }

  /** Each item's status by id. */
  async done(browser: PasskeyBrowser): Promise<Record<string, boolean>> {
    const report = await this.checklist(browser);
    return Object.fromEntries(report.items.map((item) => [item.id, item.done]));
  }

  async connectGitHub(props: { suspended?: boolean } = {}): Promise<void> {
    await this.connections.saveOwned({
      provider: 'github',
      workspaceId: this.fixture.tables.workspace[0]?.id ?? '',
      connectedBy: this.fixture.tables.user[0]?.id ?? '',
      installation: {
        ...acmeInstallation,
        suspended: props.suspended ?? false,
      },
    });
  }
}

describe('OnboardingModule', () => {
  it('leaves GitHub open on a fresh account', async () => {
    const account = new FreshAccount();
    const browser = await account.fixture.firstPerson();

    expect(await account.done(browser)).toEqual({
      connectGitHub: false,
      createInitiative: false,
    });
  });

  it('leaves GitHub open while its only installation is suspended', async () => {
    const account = new FreshAccount();
    const browser = await account.fixture.firstPerson();

    await account.connectGitHub({ suspended: true });

    expect(await account.done(browser)).toMatchObject({
      connectGitHub: false,
    });
  });

  it('ticks GitHub off as soon as it connects', async () => {
    const account = new FreshAccount();
    const browser = await account.fixture.firstPerson();

    await account.connectGitHub();
    expect(await account.done(browser)).toEqual({
      connectGitHub: true,
      createInitiative: false,
    });
  });

  it('ticks the first initiative off once a read stored one', async () => {
    const account = new FreshAccount();
    const browser = await account.fixture.firstPerson();

    account.initiativeStored = true;

    expect(await account.done(browser)).toMatchObject({
      createInitiative: true,
    });
  });
});

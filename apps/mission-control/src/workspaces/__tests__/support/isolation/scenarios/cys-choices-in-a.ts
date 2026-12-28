import { expect } from 'vitest';
import { z } from 'zod';
import { AesGcmTokenCipher } from '#src/connections/services/token-cipher/token-cipher.ts';
import type { RouteCall } from '#src/workspaces/__tests__/support/isolation/cases/contracts/route-call.ts';
import type { IsolationCaller } from '#src/workspaces/__tests__/support/isolation/isolation-caller.ts';
import type { IsolationServer } from '#src/workspaces/__tests__/support/isolation/isolation-server.ts';
import { cyId } from '#src/workspaces/__tests__/support/isolation/world/isolation-side.ts';
import type { IsolationWorld } from '#src/workspaces/__tests__/support/isolation/world/isolation-world.ts';

const cysChoicesPropsSchema = z.object({
  server: z.custom<IsolationServer>(),
  world: z.custom<IsolationWorld>(),
  caller: z.custom<IsolationCaller>(),
});

const checks = '/integrations/github/watched-checks';

/** What Cy chooses while acting in A, and what Cy then reads while acting in either workspace. */
export class CysChoicesInA {
  readonly ruled = 'alphaco-rule*';
  readonly overridden = 'alphaco-check';
  private readonly server: IsolationServer;
  private readonly world: IsolationWorld;
  private readonly caller: IsolationCaller;

  constructor(props: z.input<typeof cysChoicesPropsSchema>) {
    const parsed = cysChoicesPropsSchema.parse(props);
    this.server = parsed.server;
    this.world = parsed.world;
    this.caller = parsed.caller;
  }

  async make(): Promise<void> {
    const { a } = this.world;
    const repository = `${a.marker}-org/store`;
    await this.link();
    await this.server.database.system.execute(
      `update github_pull_request set head_sha = '${'a'.repeat(40)}' where node_id = 'PR_shared'`,
    );
    await this.lendAToken();
    await this.world.activate('cy', a);
    await this.send(`POST ${checks}/rules`, {
      url: `${checks}/rules`,
      payload: { repository, pattern: this.ruled },
    });
    await this.send(`PUT ${checks}/overrides`, {
      url: `${checks}/overrides`,
      payload: { repository, checkName: this.overridden, mode: 'ignore' },
    });
    await this.send(
      'PUT /integrations/github/review-requests/:pullRequestId/snooze',
      {
        url: '/integrations/github/review-requests/PR_shared/snooze',
        payload: {
          headSha: 'a'.repeat(40),
          until: '2030-01-01T00:00:00Z',
        },
      },
    );
  }

  async seenFrom(side: 'a' | 'b', url: string): Promise<string> {
    await this.world.activate('cy', this.world[side]);
    return this.send(`GET ${url}`, { url });
  }

  private async send(route: string, call: RouteCall): Promise<string> {
    const answered = await this.caller.request({ person: 'cy', route, call });
    expect(answered.statusCode, answered.body).toBeLessThan(300);
    return answered.body;
  }

  /** The login both workspaces' review requests name, without which Cy's feed holds none. */
  private async link(): Promise<void> {
    const sealed = new AesGcmTokenCipher({
      secret: this.server.modules.config.authSecret,
    }).seal({ plaintext: 'cy-token', context: `${cyId}:github:access` });
    await this.server.database.system.execute(
      `insert into linked_account (user_id, provider, external_id, login, url, sealed_access_token) values ('${cyId}', 'github', '5333', 'cy-hub', 'https://github.com/cy-hub', '${sealed}')`,
    );
  }

  private async lendAToken(): Promise<void> {
    const { a } = this.world;
    const tokenId = 'cccccccc-0000-4000-8000-000000000033';
    await this.server.database.system.execute(
      `insert into claude_token (id, owner_user_id, label, sealed_token, last_four) values ('${tokenId}', '${cyId}', 'cy token', 'sealed', 'AAAA')`,
    );
    await this.server.database.system.execute(
      `insert into claude_token_loan (claude_token_id, agent_profile_id, lender_user_id) values ('${tokenId}', '${a.id(30)}', '${cyId}')`,
    );
  }
}

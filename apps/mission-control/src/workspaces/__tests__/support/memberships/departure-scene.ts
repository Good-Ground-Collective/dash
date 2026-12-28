import { z } from 'zod';

import { agentProfileTable } from '#src/agent-profiles/repositories/agent-profiles/agent-profiles-table.ts';
import { claudeTokenLoanTable } from '#src/agent-profiles/repositories/claude-token-loans/claude-token-loans-table.ts';
import { claudeTokenTable } from '#src/agent-profiles/repositories/claude-tokens/claude-tokens-table.ts';
import type { PasskeyBrowser } from '#src/auth/__tests__/support/passkey-browser.ts';
import { deviceCodeTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import type {
  Answer,
  InviteDeployment,
} from '#src/workspaces/__tests__/support/invites/invite-deployment.ts';
import { workspaceMembersSchema } from '#src/workspaces/contracts/workspace-membership.ts';

const departureScenePropsSchema = z.object({
  deployment: z.custom<InviteDeployment>(),
  grace: z.custom<PasskeyBrowser>(),
  adaId: z.uuid(),
  graceId: z.uuid(),
  workspaceId: z.uuid(),
  agentId: z.uuid(),
  elsewhereAgentId: z.uuid(),
  tokenId: z.uuid(),
  phoneToken: z.string(),
});

/**
 * Ada owns a workspace Grace is a member of, and both have another. Grace lends one Claude token to
 * an agent in each, and has a phone signed in and an uncollected bench pairing in the first.
 */
export class DepartureScene {
  readonly grace: PasskeyBrowser;
  readonly adaId: string;
  readonly graceId: string;
  readonly workspaceId: string;
  readonly agentId: string;
  readonly elsewhereAgentId: string;
  readonly tokenId: string;
  readonly phoneToken: string;
  private readonly deployment: InviteDeployment;

  private constructor(props: z.input<typeof departureScenePropsSchema>) {
    const parsed = departureScenePropsSchema.parse(props);
    this.deployment = parsed.deployment;
    this.grace = parsed.grace;
    this.adaId = parsed.adaId;
    this.graceId = parsed.graceId;
    this.workspaceId = parsed.workspaceId;
    this.agentId = parsed.agentId;
    this.elsewhereAgentId = parsed.elsewhereAgentId;
    this.tokenId = parsed.tokenId;
    this.phoneToken = parsed.phoneToken;
  }

  /** Grace leaving, or Ada removing her. */
  async depart(how: 'removed' | 'left'): Promise<Answer> {
    const url = `/api/workspaces/${this.workspaceId}`;
    return this.deployment.call(
      how === 'left'
        ? { method: 'POST', url: `${url}/leave`, browser: this.grace }
        : {
            method: 'DELETE',
            url: `${url}/members/${this.graceId}`,
            browser: this.deployment.ada,
          },
    );
  }

  /** Ada giving someone a role. */
  async setRole(userId: string, role: string): Promise<Answer> {
    return this.deployment.call({
      method: 'PATCH',
      url: `/api/workspaces/${this.workspaceId}/members/${userId}`,
      browser: this.deployment.ada,
      body: { role },
    });
  }

  async members(): Promise<unknown[]> {
    const answer = await this.deployment.call({
      method: 'GET',
      url: `/api/workspaces/${this.workspaceId}/members`,
      browser: this.deployment.ada,
    });
    return workspaceMembersSchema.parse(answer.body).members;
  }

  static async set(deployment: InviteDeployment): Promise<DepartureScene> {
    const workspaceId = await deployment.workspaceId();
    const grace = await deployment.member('grace@example.com');
    const adaId = await deployment.personId('ada@example.com');
    const graceId = await deployment.personId('grace@example.com');
    const elsewhere = await deployment.workspaces.create({
      name: 'Compilers',
      ownerUserId: graceId,
    });

    const lent = await DepartureScene.lend({
      deployment,
      adaId,
      graceId,
      workspaceIds: [workspaceId, elsewhere.id],
    });
    const { system } = deployment.database;
    await system.insert(deviceCodeTable).values({
      deviceCode: 'device-code',
      userCode: 'USERCODE',
      userId: graceId,
      status: 'approved',
      workspaceId,
      benchId: 'studio',
      expiresAt: new Date(Date.now() + 60_000),
    });
    const phone = await deployment.devices.issue({
      personId: graceId,
      workspaceId,
      name: 'Phone',
      platform: 'ios',
    });

    return new DepartureScene({
      deployment,
      grace,
      adaId,
      graceId,
      workspaceId,
      ...lent,
      phoneToken: phone.token,
    });
  }

  /** An agent of Ada's in each workspace, and Grace's token lent to both. */
  private static async lend(props: {
    deployment: InviteDeployment;
    adaId: string;
    graceId: string;
    workspaceIds: string[];
  }): Promise<{ agentId: string; elsewhereAgentId: string; tokenId: string }> {
    const { system } = props.deployment.database;
    const [agent, elsewhereAgent] = await system
      .insert(agentProfileTable)
      .values(
        props.workspaceIds.map((id) => ({
          ownerUserId: props.adaId,
          workspaceId: id,
          name: 'reviewer',
          persona: '',
        })),
      )
      .returning({ id: agentProfileTable.id });
    const [token] = await system
      .insert(claudeTokenTable)
      .values({
        id: crypto.randomUUID(),
        ownerUserId: props.graceId,
        label: 'Laptop',
        sealedToken: 'sealed',
        lastFour: 'AAAA',
      })
      .returning({ id: claudeTokenTable.id });
    await system.insert(claudeTokenLoanTable).values(
      [agent!.id, elsewhereAgent!.id].map((agentProfileId) => ({
        claudeTokenId: token!.id,
        lenderUserId: props.graceId,
        agentProfileId,
      })),
    );
    return {
      agentId: agent!.id,
      elsewhereAgentId: elsewhereAgent!.id,
      tokenId: token!.id,
    };
  }
}

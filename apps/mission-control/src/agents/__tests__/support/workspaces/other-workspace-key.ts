import { z } from 'zod';

import type { AgentsHarness } from '#src/agents/__tests__/support/agents-harness.ts';
import type { NewServiceAccount } from '#src/auth/contracts/service-account.ts';

/** A service account's key in a workspace the harness's owner isn't in: the headers that report with it, and that workspace's id. */
export class OtherWorkspaceKey {
  static async create(props: {
    served: AgentsHarness;
    account: NewServiceAccount;
  }): Promise<{ headers: { authorization: string }; workspaceId: string }> {
    const { accounts } = props.served;
    const created = await accounts.createAccount({
      cookie: await accounts.memberOfAnotherWorkspace(),
      account: props.account,
    });
    const userId = accounts.personIdOf({ email: 'grace@example.com' });
    const { workspaceId } = z
      .object({ workspaceId: z.uuid() })
      .parse(
        accounts.tables.workspaceMember.find(
          (member) => member.userId === userId,
        ),
      );
    const authorization = `Bearer ${created.apiKey.secret}`;
    return { headers: { authorization }, workspaceId };
  }
}

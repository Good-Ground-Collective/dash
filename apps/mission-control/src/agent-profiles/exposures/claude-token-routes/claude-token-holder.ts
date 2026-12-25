import { z } from 'zod';

import { AgentProfilesSignInRequiredError } from '#src/agent-profiles/errors.ts';
import type { Identity } from '#src/auth/services/identity/identity.ts';
import { SignedInPerson } from '#src/auth/services/signed-in-person/signed-in-person.ts';

const claudeTokenHolderPropsSchema = z.object({
  identity: z.custom<Pick<Identity, 'session'>>(),
});

/** The person a route over Claude tokens and their loans answers to. */
export class ClaudeTokenHolder {
  private readonly person: SignedInPerson;

  constructor(props: z.input<typeof claudeTokenHolderPropsSchema>) {
    this.person = new SignedInPerson({
      identity: claudeTokenHolderPropsSchema.parse(props).identity,
    });
  }

  /** The signed-in person's id. Rejects with `AgentProfilesSignInRequiredError` without a person's session. */
  async of(request: Parameters<SignedInPerson['of']>[0]): Promise<string> {
    const userId = await this.person.of(request);
    if (userId === null) {
      throw new AgentProfilesSignInRequiredError();
    }
    return userId;
  }
}

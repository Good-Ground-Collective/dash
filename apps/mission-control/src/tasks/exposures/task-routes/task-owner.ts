import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import { SignedInPerson } from '#src/auth/services/signed-in-person/signed-in-person.ts';
import { TasksSignInRequiredError } from '#src/tasks/errors.ts';

const taskOwnerPropsSchema = z.object({
  identity: z.custom<Pick<Identity, 'session'>>(),
});

/** The person a task route answers to. */
export class TaskOwner {
  private readonly person: SignedInPerson;

  constructor(props: z.input<typeof taskOwnerPropsSchema>) {
    this.person = new SignedInPerson({
      identity: taskOwnerPropsSchema.parse(props).identity,
    });
  }

  /** The signed-in person's id. Rejects with `TasksSignInRequiredError` without a person's session. */
  async of(request: Parameters<SignedInPerson['of']>[0]): Promise<string> {
    const userId = await this.person.of(request);
    if (userId === null) {
      throw new TasksSignInRequiredError();
    }
    return userId;
  }
}

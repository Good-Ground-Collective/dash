import { z } from 'zod';

import type { LinkedAccountRepository } from '#src/connections/repositories/linked-accounts/linked-account-repository.ts';

const linkedLoginsPropsSchema = z.object({
  linkedAccounts: z.custom<Pick<LinkedAccountRepository, 'find'>>(),
});

/** The provider logins people have linked, which decide whose work is theirs. */
export class LinkedLogins {
  private readonly linkedAccounts: Pick<LinkedAccountRepository, 'find'>;

  constructor(props: z.input<typeof linkedLoginsPropsSchema>) {
    this.linkedAccounts = linkedLoginsPropsSchema.parse(props).linkedAccounts;
  }

  /** The person's GitHub login, or `null` when they have linked no GitHub account. */
  async githubLoginOf(props: { userId: string }): Promise<string | null> {
    const linked = await this.linkedAccounts.find({
      userId: props.userId,
      provider: 'github',
    });
    return linked?.account.login ?? null;
  }

  /** Whether two GitHub logins name the same account, which GitHub compares without regard to case. A missing login names no account. */
  static same(login: string | null, other: string): boolean {
    return login?.toLowerCase() === other.toLowerCase();
  }
}

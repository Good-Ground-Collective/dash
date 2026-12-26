import { z } from 'zod';

import type { MemoryUserRow } from '#src/auth/__tests__/support/in-memory-service-principals.ts';
import type { PersonName } from '#src/auth/contracts/person-name.ts';
import type { PersonNames } from '#src/auth/repositories/person-names/person-names.ts';

const inMemoryPersonNamesPropsSchema = z.object({
  users: z
    .custom<MemoryUserRow[]>((value) => Array.isArray(value))
    .default(() => [])
    .describe('The user table, kept by reference.'),
});

/** People's names over the in-memory user table. */
export class InMemoryPersonNames implements PersonNames {
  private readonly users: MemoryUserRow[];

  constructor(props: z.input<typeof inMemoryPersonNamesPropsSchema> = {}) {
    this.users = inMemoryPersonNamesPropsSchema.parse(props).users;
  }

  async named(userIds: readonly string[]): Promise<Map<string, PersonName>> {
    return new Map(
      this.users
        .filter((user) => userIds.includes(user.id))
        .map((user) => [user.id, { userId: user.id, name: user.name ?? '' }]),
    );
  }
}

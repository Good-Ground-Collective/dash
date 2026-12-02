import { and, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';

import { linkedAccountTable } from '#src/connections/repositories/linked-accounts/linked-accounts-table.ts';
import type { Database } from '#src/platform/services/database/database.ts';

const drizzleMentionRecipientRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

/** A Dash person and the login their linked GitHub account has. */
export interface GithubPerson {
  userId: string;
  login: string;
}

export interface MentionRecipientRepository {
  /** The Dash people whose linked GitHub account has one of these logins, compared without regard to case. */
  githubPeople(props: { logins: readonly string[] }): Promise<GithubPerson[]>;
  /** The linked GitHub account of each of these Dash people that has one. */
  githubPeopleOf(props: {
    userIds: readonly string[];
  }): Promise<GithubPerson[]>;
}

export class DrizzleMentionRecipientRepository implements MentionRecipientRepository {
  private readonly database: Database;

  constructor(
    props: z.input<typeof drizzleMentionRecipientRepositoryPropsSchema>,
  ) {
    this.database =
      drizzleMentionRecipientRepositoryPropsSchema.parse(props).database;
  }

  async githubPeople(props: {
    logins: readonly string[];
  }): Promise<GithubPerson[]> {
    if (props.logins.length === 0) {
      return [];
    }
    return this.database.orm
      .select({
        userId: linkedAccountTable.userId,
        login: linkedAccountTable.login,
      })
      .from(linkedAccountTable)
      .where(
        and(
          eq(linkedAccountTable.provider, 'github'),
          inArray(
            sql`lower(${linkedAccountTable.login})`,
            props.logins.map((login) => login.toLowerCase()),
          ),
        ),
      );
  }

  async githubPeopleOf(props: {
    userIds: readonly string[];
  }): Promise<GithubPerson[]> {
    if (props.userIds.length === 0) {
      return [];
    }
    return this.database.orm
      .select({
        userId: linkedAccountTable.userId,
        login: linkedAccountTable.login,
      })
      .from(linkedAccountTable)
      .where(
        and(
          eq(linkedAccountTable.provider, 'github'),
          inArray(linkedAccountTable.userId, [...props.userIds]),
        ),
      );
  }
}

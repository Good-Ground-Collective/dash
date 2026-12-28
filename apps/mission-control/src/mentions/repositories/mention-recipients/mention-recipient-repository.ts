import { and, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';

import { linkedAccountTable } from '#src/connections/repositories/linked-accounts/linked-accounts-table.ts';
import type {
  Database,
  DatabaseExecutor,
} from '#src/platform/services/database/database.ts';
import { workspaceMemberTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

const drizzleMentionRecipientRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

/** A Dash person and the login their linked GitHub account has. */
export interface GithubPerson {
  userId: string;
  login: string;
}

export interface MentionRecipientRepository {
  /** The workspace's members whose linked GitHub account has one of these logins, compared without regard to case. */
  githubPeople(props: {
    logins: readonly string[];
    workspaceId: string;
  }): Promise<GithubPerson[]>;
  /** The linked GitHub account of each of these Dash people that has one and is a member of the workspace. */
  githubPeopleOf(props: {
    userIds: readonly string[];
    workspaceId: string;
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
    workspaceId: string;
  }): Promise<GithubPerson[]> {
    if (props.logins.length === 0) {
      return [];
    }
    return this.database.inWorkspace(props.workspaceId, (tx) =>
      this.membersIn(tx, props.workspaceId).where(
        and(
          eq(linkedAccountTable.provider, 'github'),
          inArray(
            sql`lower(${linkedAccountTable.login})`,
            props.logins.map((login) => login.toLowerCase()),
          ),
        ),
      ),
    );
  }

  async githubPeopleOf(props: {
    userIds: readonly string[];
    workspaceId: string;
  }): Promise<GithubPerson[]> {
    if (props.userIds.length === 0) {
      return [];
    }
    return this.database.inWorkspace(props.workspaceId, (tx) =>
      this.membersIn(tx, props.workspaceId).where(
        and(
          eq(linkedAccountTable.provider, 'github'),
          inArray(linkedAccountTable.userId, [...props.userIds]),
        ),
      ),
    );
  }

  private membersIn(executor: DatabaseExecutor, workspaceId: string) {
    return executor
      .select({
        userId: linkedAccountTable.userId,
        login: linkedAccountTable.login,
      })
      .from(linkedAccountTable)
      .innerJoin(
        workspaceMemberTable,
        and(
          eq(workspaceMemberTable.userId, linkedAccountTable.userId),
          eq(workspaceMemberTable.workspaceId, workspaceId),
        ),
      );
  }
}

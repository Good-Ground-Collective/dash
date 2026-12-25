import {
  type AuthContext,
  type BetterAuthPlugin,
  getCurrentAdapter,
} from 'better-auth';

/** A membership as Better Auth's adapter reads it, as far as choosing a workspace needs. */
interface StoredMembership {
  workspaceId: string;
  lastUsedAt?: Date | null;
  createdAt: Date;
}

export interface SessionWorkspace {
  /** Adds `activeWorkspaceId` to Better Auth's `session` and fills it when a session is created: the person's most recently used workspace, else the one they joined first, else `null`. */
  readonly plugin: BetterAuthPlugin;
}

/** Remembers where a person last worked, so a new sign-in starts there. Reads inside the caller's transaction, so a membership written in it, as setup's is, counts. */
export class LastUsedSessionWorkspace implements SessionWorkspace {
  readonly plugin: BetterAuthPlugin;

  constructor() {
    this.plugin = {
      id: 'session-workspace',
      schema: {
        session: {
          fields: {
            activeWorkspaceId: {
              type: 'string',
              required: false,
              input: false,
            },
          },
        },
      },
      init: (context) => ({
        options: {
          databaseHooks: {
            session: {
              create: {
                before: async (session) => ({
                  data: {
                    activeWorkspaceId: await this.lastUsed({
                      context,
                      userId: session.userId,
                    }),
                  },
                }),
              },
            },
          },
        },
      }),
    };
  }

  private async lastUsed(props: {
    context: AuthContext;
    userId: string;
  }): Promise<string | null> {
    const adapter = await getCurrentAdapter(props.context.adapter);
    const memberships = await adapter.findMany<StoredMembership>({
      model: 'workspaceMember',
      where: [{ field: 'userId', value: props.userId }],
    });

    const [first] = memberships.toSorted(
      (one, other) =>
        (other.lastUsedAt?.getTime() ?? 0) - (one.lastUsedAt?.getTime() ?? 0) ||
        one.createdAt.getTime() - other.createdAt.getTime() ||
        one.workspaceId.localeCompare(other.workspaceId),
    );
    return first?.workspaceId ?? null;
  }
}

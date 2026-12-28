import { randomUUID } from 'node:crypto';

import type { AgentQuestion } from '@good-ground-collective/agentic-communication-standards';
import { eq, inArray } from 'drizzle-orm';
import pg from 'pg';
import { z } from 'zod';

import {
  type ArtifactWorld,
  artifactColleagueName,
  artifactOwnerName,
  artifactPrincipals,
  otherArtifactWorkspaceId,
} from '#src/artifacts/__tests__/support/artifact-world.ts';
import { DrizzleArtifactComments } from '#src/artifacts/repositories/artifact-comments/artifact-comments.ts';
import { DrizzleArtifactLibrary } from '#src/artifacts/repositories/artifact-library/artifact-library.ts';
import { DrizzleArtifactTickets } from '#src/artifacts/repositories/artifact-tickets/artifact-tickets.ts';
import { DrizzleArtifactObjects } from '#src/artifacts/repositories/artifact-objects/artifact-objects.ts';
import { artifactObjectTable } from '#src/artifacts/repositories/artifact-objects/artifact-objects-table.ts';
import { DrizzleArtifactRenders } from '#src/artifacts/repositories/artifact-renders/artifact-renders.ts';
import { artifactCommentTable } from '#src/artifacts/repositories/artifact-comments/artifact-comments-table.ts';
import { artifactRenderTable } from '#src/artifacts/repositories/artifact-renders/artifact-renders-table.ts';
import { DrizzleArtifacts } from '#src/artifacts/repositories/artifacts/artifacts.ts';
import { artifactVersionTable } from '#src/artifacts/repositories/artifacts/artifact-versions-table.ts';
import { artifactTable } from '#src/artifacts/repositories/artifacts/artifacts-table.ts';
import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { serviceProfileTable } from '#src/auth/repositories/service-principals/service-principals-table.ts';
import { MigrationsFolder } from '#src/platform/__tests__/support/migrations-folder.ts';
import { PostgresDatabase } from '#src/platform/services/database/database.ts';
import { agentQuestionTable } from '#src/questions/repositories/agent-questions/agent-questions-table.ts';
import { researchThreadTable } from '#src/tasks/repositories/research-threads/research-threads-table.ts';
import { SeededFoundingWorkspace } from '#src/workspaces/__tests__/support/seeded-founding-workspace.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { workspaceTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

const artifactsDatabasePropsSchema = z.object({ url: z.url() });

/**
 * A migrated database of its own on the test Postgres, so test files running side by side never
 * reset each other's rows. After each reset it holds the owner and their colleague, the founding
 * workspace and another, three agents of the founding one and one of the other, and no artifacts.
 */
export class ArtifactsDatabase implements ArtifactWorld {
  readonly database: PostgresDatabase;
  readonly objects: DrizzleArtifactObjects;
  readonly artifacts: DrizzleArtifacts;
  readonly renders: DrizzleArtifactRenders;
  readonly comments: DrizzleArtifactComments;
  readonly tickets: DrizzleArtifactTickets;
  readonly library: DrizzleArtifactLibrary;

  private constructor(props: z.input<typeof artifactsDatabasePropsSchema>) {
    const parsed = artifactsDatabasePropsSchema.parse(props);
    this.database = new PostgresDatabase({
      url: parsed.url,
      queryTimeoutMilliseconds: 0,
    });
    this.objects = new DrizzleArtifactObjects({ database: this.database });
    this.artifacts = new DrizzleArtifacts({ database: this.database });
    this.renders = new DrizzleArtifactRenders({ database: this.database });
    this.comments = new DrizzleArtifactComments({ database: this.database });
    this.tickets = new DrizzleArtifactTickets({ database: this.database });
    this.library = new DrizzleArtifactLibrary({ database: this.database });
  }

  async question(): Promise<string> {
    const id = randomUUID();
    await this.database.system.insert(agentQuestionTable).values({
      id,
      reportedBy: artifactPrincipals.first,
      sessionId: 'session-1',
      // SAFETY: the column is jsonb, which no repository under test reads back as a question.
      message: {} as AgentQuestion,
    });
    return id;
  }

  async stampVersion(versionId: string, at: Date): Promise<void> {
    await this.database.system
      .update(artifactVersionTable)
      .set({ createdAt: at })
      .where(eq(artifactVersionTable.id, versionId));
  }

  async closeQuestion(questionId: string): Promise<void> {
    await this.database.system
      .update(agentQuestionTable)
      .set({ status: 'withdrawn', closedAt: new Date() })
      .where(eq(agentQuestionTable.id, questionId));
  }

  async questionAbout(ticket: string): Promise<string> {
    const id = randomUUID();
    await this.database.system.insert(agentQuestionTable).values({
      id,
      reportedBy: artifactPrincipals.first,
      sessionId: 'session-1',
      // SAFETY: only the ticket link is read back, and the column is jsonb.
      message: { payload: { links: { ticket } } } as AgentQuestion,
    });
    return id;
  }

  async reset(): Promise<void> {
    const system = this.database.system;
    await system.delete(artifactCommentTable);
    await system.delete(artifactRenderTable);
    await system.delete(artifactVersionTable);
    await system.delete(artifactTable);
    await system.delete(artifactObjectTable);
    await system.delete(agentQuestionTable);
    await system.delete(serviceProfileTable);
    await system.delete(researchThreadTable);
    await system
      .delete(userTable)
      .where(inArray(userTable.id, Object.values(artifactPrincipals)));
    await this.seedUsers();
    await SeededFoundingWorkspace.in(this.database);
    await system
      .insert(workspaceTable)
      .values({ id: otherArtifactWorkspaceId, name: 'Another workspace' })
      .onConflictDoNothing();
    await system.insert(serviceProfileTable).values([
      {
        principalId: artifactPrincipals.first,
        ownerUserId: artifactPrincipals.owner,
        workspaceId: foundingWorkspaceId,
        agentName: 'agent-one',
        description: 'The first agent',
      },
      {
        principalId: artifactPrincipals.second,
        ownerUserId: artifactPrincipals.owner,
        workspaceId: foundingWorkspaceId,
        agentName: 'agent-two',
        description: 'The second agent',
      },
      {
        principalId: artifactPrincipals.unnamed,
        ownerUserId: artifactPrincipals.owner,
        workspaceId: foundingWorkspaceId,
        agentName: 'agent-unnamed',
        description: 'An agent with no name',
      },
      {
        principalId: artifactPrincipals.elsewhere,
        ownerUserId: artifactPrincipals.owner,
        workspaceId: otherArtifactWorkspaceId,
        agentName: 'agent-elsewhere',
        description: 'An agent of the other workspace',
      },
    ]);
  }

  /** Deletes an agent's account, which takes its artifacts with it. */
  async deletePrincipal(principalId: string): Promise<void> {
    await this.database.system
      .delete(userTable)
      .where(inArray(userTable.id, [principalId]));
  }

  /** Deletes a question the way an agent's account deletion would. */
  async deleteQuestion(questionId: string): Promise<void> {
    await this.database.system
      .delete(agentQuestionTable)
      .where(inArray(agentQuestionTable.id, [questionId]));
  }

  async close(): Promise<void> {
    await this.database.close();
  }

  private async seedUsers(): Promise<void> {
    await this.database.system.insert(userTable).values([
      {
        id: artifactPrincipals.owner,
        name: artifactOwnerName,
        email: 'ada@example.com',
      },
      {
        id: artifactPrincipals.colleague,
        name: artifactColleagueName,
        email: 'grace@example.com',
      },
      {
        id: artifactPrincipals.first,
        name: 'Agent one',
        email: 'agent-one@example.com',
      },
      {
        id: artifactPrincipals.second,
        name: 'Agent two',
        email: 'agent-two@example.com',
      },
      {
        id: artifactPrincipals.unnamed,
        name: '',
        email: 'agent-unnamed@example.com',
      },
      {
        id: artifactPrincipals.elsewhere,
        name: 'Agent elsewhere',
        email: 'agent-elsewhere@example.com',
      },
    ]);
  }

  /** Creates `name` on the server at `serverUrl` when it is missing, and migrates it. */
  static async open(props: {
    serverUrl: string;
    name: string;
  }): Promise<ArtifactsDatabase> {
    const server = new pg.Client({ connectionString: props.serverUrl });
    await server.connect();
    try {
      const existing = await server.query(
        'select 1 from pg_database where datname = $1',
        [props.name],
      );
      if (existing.rowCount === 0) {
        await server.query(`create database "${props.name}"`);
      }
    } finally {
      await server.end();
    }

    const url = new URL(props.serverUrl);
    url.pathname = `/${props.name}`;
    const opened = new ArtifactsDatabase({ url: url.toString() });
    await opened.database.migrate({
      migrationsFolder: MigrationsFolder.path(),
    });
    return opened;
  }
}

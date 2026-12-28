import { inject } from 'vitest';
import { z } from 'zod';

import { MissionStatusFixtures } from '#src/missions/__tests__/support/mission-status-fixtures.ts';
import { DatabaseBeforeMigration } from '#src/platform/__tests__/support/database-before-migration.ts';
import { MigrationsFolder } from '#src/platform/__tests__/support/migrations-folder.ts';
import type { PostgresDatabase } from '#src/platform/services/database/database.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');

/** Ada is in the founding workspace and an older one, Grace in two others, and Linus in none. */
export const people = {
  ada: 'e0000000-0000-4000-8000-0000000000a1',
  grace: 'e0000000-0000-4000-8000-0000000000a2',
  linus: 'e0000000-0000-4000-8000-0000000000a3',
} as const;

/** `older` was made first and the founding workspace last. */
export const workspaces = {
  older: 'e0000000-0000-4000-8000-00000000000b',
  newer: 'e0000000-0000-4000-8000-00000000000a',
  founding: foundingWorkspaceId,
} as const;

/** Ada's benches: `forge` in the `newer` workspace and `anvil` in the `older` one. */
export const benches = {
  forge: 'e0000000-0000-4000-8000-0000000000f1',
  anvil: 'e0000000-0000-4000-8000-0000000000f2',
} as const;

const deploymentPropsSchema = z.object({
  database: z.custom<PostgresDatabase>(),
});

interface StoredStatus {
  id: number;
  reportedBy: string;
  ownerUserId: string;
  scopeId: string;
  complete?: boolean;
  /** The minute of the hour it was emitted. */
  emitted: number;
  received?: number;
}

interface StoredNote {
  id: number;
  ownerUserId: string;
  reportedBy?: string;
  questionId?: string;
  kind?: 'handoff' | 'decision';
  scopeId: string;
  /** The minute of the hour it was received. */
  received: number;
}

interface StoredMission {
  id: number;
  workspaceId: string;
  ownerUserId: string;
  objectiveId: string;
  state: 'queued' | 'running' | 'waiting_on_you' | 'resumable' | 'done';
  /** The minute of the hour it was queued. */
  queued: number;
  stopRequested?: boolean;
  cancelRequested?: boolean;
  claimId?: string;
  benchId?: string;
}

/** A database migrated to the step before mission statuses, notes and marks had a workspace, holding people and whatever a test stores. */
export class DeploymentBeforeMissionWorkspaces {
  readonly database: PostgresDatabase;

  private constructor(props: z.input<typeof deploymentPropsSchema>) {
    this.database = deploymentPropsSchema.parse(props).database;
  }

  async rows(query: string): Promise<unknown[]> {
    const result = await this.database.system.execute(query);
    return result.rows;
  }

  async run(statements: readonly string[]): Promise<void> {
    for (const statement of statements) {
      await this.database.system.execute(statement);
    }
  }

  async upgrade(): Promise<void> {
    await this.database.migrate({ migrationsFolder: MigrationsFolder.path() });
  }

  async storePeople(): Promise<void> {
    await this.run(
      (
        [
          [people.ada, 'Ada', 1],
          [people.grace, 'Grace', 2],
          [people.linus, 'Linus', 3],
        ] as const
      ).map(
        ([id, name, day]) =>
          `insert into "user" (id, name, email, kind, created_at) values ('${id}', '${name}', '${name}@example.com', 'user', '2026-01-0${day}')`,
      ),
    );
  }

  /** The three workspaces, their members and Ada's two benches, after the people. */
  async storeWorkspaces(): Promise<void> {
    await this.run([
      `insert into workspace (id, name, created_at) values ('${workspaces.older}', 'Older', '2026-01-01'), ('${workspaces.newer}', 'Newer', '2026-02-01'), ('${workspaces.founding}', 'Founding', '2026-03-01')`,
    ]);
    await this.member(workspaces.older, people.ada, '2026-01-01');
    await this.member(workspaces.founding, people.ada, '2026-03-01');
    await this.member(workspaces.newer, people.grace, '2026-02-01');
    await this.member(workspaces.older, people.grace, '2026-03-01');
    await this.run(
      (
        [
          [benches.forge, workspaces.newer, 'forge'],
          [benches.anvil, workspaces.older, 'anvil'],
        ] as const
      ).flatMap(([id, workspaceId, name]) => [
        `insert into "user" (id, name, email, kind) values ('${id}', '${name}', '${name}@example.com', 'service')`,
        `insert into service_profile (principal_id, owner_user_id, workspace_id, bench_id, description) values ('${id}', '${people.ada}', '${workspaceId}', '${name}', 'A bench')`,
      ]),
    );
  }

  async status(status: StoredStatus): Promise<void> {
    const message = MissionStatusFixtures.message({
      scopeId: status.scopeId,
    });
    message.payload.status.complete = status.complete ?? false;
    await this.run([
      `insert into mission_status (id, owner_user_id, reported_by, repository, scope_kind, scope_id, session_id, harness, message, emitted_at, received_at) values ('${DeploymentBeforeMissionWorkspaces.id(status.id)}', '${status.ownerUserId}', '${status.reportedBy}', 'example/widgets', 'epic', '${status.scopeId}', '${message.payload.sessionId}', 'claude-code', '${JSON.stringify(message).replaceAll("'", "''")}', '${DeploymentBeforeMissionWorkspaces.at(status.emitted)}', '${DeploymentBeforeMissionWorkspaces.at(status.received ?? status.emitted)}')`,
    ]);
  }

  async note(note: StoredNote): Promise<void> {
    const author = {
      kind: 'agent',
      reporterName: 'forge',
      harness: 'claude-code',
      sessionId: 'session-notes',
      agentId: null,
      agentType: null,
    };
    await this.run([
      `insert into mission_note (id, owner_user_id, reported_by, repository, scope_kind, scope_id, kind, fields, author, question_id, question_index, written_at, received_at) values ('${DeploymentBeforeMissionWorkspaces.id(note.id)}', '${note.ownerUserId}', ${DeploymentBeforeMissionWorkspaces.text(note.reportedBy)}, 'example/widgets', 'epic', '${note.scopeId}', '${note.kind ?? 'handoff'}', '{}', '${JSON.stringify(author)}', ${DeploymentBeforeMissionWorkspaces.text(note.questionId)}, ${note.questionId === undefined ? 'null' : '0'}, '${DeploymentBeforeMissionWorkspaces.at(note.received)}', '${DeploymentBeforeMissionWorkspaces.at(note.received)}')`,
    ]);
  }

  async replaced(noteId: number, replacedBy: number): Promise<void> {
    await this.run([
      `update mission_note set replaced_by = '${DeploymentBeforeMissionWorkspaces.id(replacedBy)}' where id = '${DeploymentBeforeMissionWorkspaces.id(noteId)}'`,
    ]);
  }

  /** A question the key asked, which a decision can have been made from. */
  async question(id: string, reportedBy: string): Promise<void> {
    await this.run([
      `insert into agent_question (id, reported_by, session_id, message) values ('${id}', '${reportedBy}', 'session-notes', '{}')`,
    ]);
  }

  async mark(mark: {
    ownerUserId: string;
    scopeId: string;
    seen?: number;
    resumed?: number;
  }): Promise<void> {
    await this.run([
      `insert into mission_note_mark (owner_user_id, repository, scope_kind, scope_id, seen_at, resumed_at) values ('${mark.ownerUserId}', 'example/widgets', 'epic', '${mark.scopeId}', ${DeploymentBeforeMissionWorkspaces.time(mark.seen)}, ${DeploymentBeforeMissionWorkspaces.time(mark.resumed)})`,
    ]);
  }

  async mission(mission: StoredMission): Promise<void> {
    const id = DeploymentBeforeMissionWorkspaces.id(mission.id);
    const held = mission.claimId === undefined ? null : mission.claimId;
    await this.run([
      `insert into research_thread (id, workspace_id, owner_user_id, title) values ('${id}', '${mission.workspaceId}', '${mission.ownerUserId}', 'Mission')`,
      `insert into task (id, workspace_id, thread_id, origin, owner_user_id, service_profile_id, bench_name, kind, question, state, queued_at, claim_id, lease_expires_at, stop_requested_at, cancel_requested_at, mission_objective_id, mission_scope_kind, mission_scope_id, mission_settings) values ('${id}', '${mission.workspaceId}', '${id}', 'new', '${mission.ownerUserId}', ${DeploymentBeforeMissionWorkspaces.text(mission.benchId)}, 'bench', 'chat', 'Run it.', '${mission.state}', '${DeploymentBeforeMissionWorkspaces.at(mission.queued)}', ${DeploymentBeforeMissionWorkspaces.text(held ?? undefined)}, ${held === null ? 'null' : `'${DeploymentBeforeMissionWorkspaces.at(59)}'`}, ${mission.stopRequested === true ? 'now()' : 'null'}, ${mission.cancelRequested === true ? 'now()' : 'null'}, '${mission.objectiveId}', 'epic', '12', '{"trustedLogins":["octocat"],"baseBranch":"main","ticketsInFlight":1}')`,
    ]);
  }

  async pendingStop(props: {
    id: number;
    reportedBy: string;
    requestedByUserId: string;
    requestedAt: string;
  }): Promise<void> {
    await this.run([
      `insert into mission_stop (id, session_id, reported_by, requested_by_user_id, repository, scope_kind, scope_id, message, requested_at) values ('${DeploymentBeforeMissionWorkspaces.id(props.id)}', '${MissionStatusFixtures.SESSION}', '${props.reportedBy}', '${props.requestedByUserId}', 'example/widgets', 'epic', '662', '{}', '${props.requestedAt}')`,
    ]);
  }

  private async member(
    workspaceId: string,
    userId: string,
    createdAt: string,
  ): Promise<void> {
    await this.run([
      `insert into workspace_member (workspace_id, user_id, role, created_at) values ('${workspaceId}', '${userId}', 'member', '${createdAt}')`,
    ]);
  }

  /** The database `name`, empty of people too, stopped before the step under test. */
  static async create(
    name: string,
  ): Promise<DeploymentBeforeMissionWorkspaces> {
    const database = await DatabaseBeforeMigration.create({
      serverUrl: databaseUrl ?? '',
      name,
      migration: 'mission_workspaces',
    });
    return new DeploymentBeforeMissionWorkspaces({ database });
  }

  static id(suffix: number): string {
    return `e1000000-0000-4000-8000-${String(suffix).padStart(12, '0')}`;
  }

  static at(minute: number): string {
    return `2026-12-05T10:${String(minute).padStart(2, '0')}:00.000Z`;
  }

  private static time(minute: number | undefined): string {
    return minute === undefined
      ? 'null'
      : `'${DeploymentBeforeMissionWorkspaces.at(minute)}'`;
  }

  private static text(value: string | undefined): string {
    return value === undefined ? 'null' : `'${value}'`;
  }
}

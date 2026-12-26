import type { SeededRows } from '#src/workspaces/__tests__/support/memberships/seeded/seeded-rows.ts';

/** A seeded workspace’s missions, agent sessions and artifacts. */
export class SeededMissionData {
  static statements(rows: SeededRows): string[] {
    return [
      ...SeededMissionData.missions(rows),
      ...SeededMissionData.sessions(rows),
      ...SeededMissionData.artifacts(rows),
    ];
  }

  private static missions(rows: SeededRows): string[] {
    const { workspaceId, memberId, tag } = rows;
    const at = '2026-01-01T00:00:00Z';
    const reporter = { reported_by: rows.id(11) };
    const scope = { scope_kind: 'epic', scope_id: 'E' };
    const session = { session_id: `session-${tag}` };
    const inWorkspace = { workspace_id: workspaceId };
    return [
      rows.insert('mission_status', {
        ...reporter,
        ...scope,
        ...session,
        ...inWorkspace,
        harness: 'claude',
        message: '{}',
        emitted_at: at,
      }),
      rows.insert('mission_stop', {
        id: rows.id(40),
        ...session,
        ...reporter,
        ...scope,
        requested_by_user_id: memberId,
        message: '{}',
        requested_at: at,
      }),
      rows.insert('mission_note', {
        id: rows.id(41),
        ...scope,
        ...inWorkspace,
        kind: 'decision',
        fields: '{}',
        author: '{}',
        written_at: at,
      }),
      rows.insert('mission_note_mark', {
        ...scope,
        ...inWorkspace,
        owner_user_id: memberId,
        seen_at: at,
      }),
      rows.insert('mission_note_resume', {
        ...scope,
        ...inWorkspace,
        resumed_at: at,
      }),
    ];
  }

  private static sessions(rows: SeededRows): string[] {
    const { workspaceId, tag } = rows;
    const at = '2026-01-01T00:00:00Z';
    const reporter = { reported_by: rows.id(11) };
    const session = { session_id: `session-${tag}` };
    const inWorkspace = { workspace_id: workspaceId };
    return [
      rows.insert('agent_session', {
        ...reporter,
        ...session,
        ...inWorkspace,
        reporter_name: 'CI',
        harness: 'claude',
        status: 'working',
        highest_seq: 1,
        reported_at: at,
      }),
      rows.insert('agent_heartbeat', {
        ...reporter,
        ...session,
        ...inWorkspace,
        reporter_name: 'CI',
        seq: 1,
        harness: 'claude',
        status: 'working',
        emitted_at: at,
      }),
      rows.insert('agent_session_usage', {
        ...reporter,
        ...session,
        ...inWorkspace,
        measure: 'cost',
        series: 'default',
        start_time_unix_nano: 1,
        time_unix_nano: 2,
        value: 1,
      }),
      rows.insert('agent_question', {
        id: rows.id(42),
        ...reporter,
        ...session,
        message: '{}',
      }),
    ];
  }

  private static artifacts(rows: SeededRows): string[] {
    const { workspaceId, ownerId, tag } = rows;
    const artifactId = rows.id(50);
    const versionId = rows.id(51);
    const bench = { service_profile_id: rows.id(11) };
    return [
      rows.insert('artifact', {
        id: artifactId,
        ...bench,
        session_id: `session-${tag}`,
        title: 'Page',
        kind: 'html',
        latest_version: 1,
        workspace_id: workspaceId,
      }),
      rows.insert('artifact_version', {
        id: versionId,
        artifact_id: artifactId,
        version: 1,
        widths: '{}',
        variants: '[]',
        title: 'Page',
        kind: 'html',
      }),
      ...SeededMissionData.waiting(rows, artifactId),
      rows.insert('artifact_object', {
        ...bench,
        sha256: 'sha',
        bytes: 1,
        media_type: 'text/html',
        object_key: `object-${tag}`,
      }),
      rows.insert('artifact_render', {
        version_id: versionId,
        variant_key: 'a',
        width: 'wide',
      }),
      rows.insert('artifact_comment', {
        id: rows.id(52),
        artifact_id: artifactId,
        version: 1,
        author_user_id: ownerId,
        body: 'Nice',
        number: 1,
      }),
      rows.insert('artifact_question', {
        artifact_id: artifactId,
        question_id: rows.id(42),
      }),
    ];
  }

  /** The Needs you items of an artifact and of a question, neither read through a connection. */
  private static waiting(rows: SeededRows, artifactId: string): string[] {
    const { workspaceId, ownerId, tag } = rows;
    return [
      rows.insert('needs_you_item', {
        id: rows.id(53),
        workspace_id: workspaceId,
        kind: 'artifact_to_look_at',
        owner_user_id: ownerId,
        artifact_id: artifactId,
      }),
      rows.insert('needs_you_item', {
        id: rows.id(54),
        workspace_id: workspaceId,
        kind: 'needs_input',
        reported_by: rows.id(11),
        session_id: `session-${tag}`,
      }),
    ];
  }
}

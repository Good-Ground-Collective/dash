import type { SeededRows } from '#src/workspaces/__tests__/support/memberships/seeded/seeded-rows.ts';

/** A seeded workspace’s missions, agent sessions and artifacts. */
export class SeededMissionData {
  static statements(rows: SeededRows): string[] {
    return [
      ...SeededMissionData.missions(rows),
      ...SeededMissionData.reports(rows),
      ...SeededMissionData.sessions(rows),
      ...SeededMissionData.artifacts(rows),
    ];
  }

  private static missions(rows: SeededRows): string[] {
    const { workspaceId, memberId, tag } = rows;
    const at = '2026-01-01T00:00:00Z';
    const reporter = { reportedBy: rows.id(11) };
    const scope = { scopeKind: 'epic', scopeId: 'E' };
    const session = { sessionId: `session-${tag}` };
    const inWorkspace = { workspaceId: workspaceId };
    return [
      rows.insert('mission_status', {
        ...reporter,
        ...scope,
        ...session,
        ...inWorkspace,
        harness: 'claude',
        message: '{}',
        emittedAt: at,
      }),
      rows.insert('mission_stop', {
        id: rows.id(40),
        ...session,
        ...reporter,
        ...scope,
        requestedByUserId: memberId,
        message: '{}',
        requestedAt: at,
      }),
      rows.insert('mission_note', {
        id: rows.id(41),
        ...scope,
        ...inWorkspace,
        kind: 'decision',
        fields: '{}',
        author: '{}',
        writtenAt: at,
      }),
      rows.insert('mission_note_mark', {
        ...scope,
        ...inWorkspace,
        ownerUserId: memberId,
        seenAt: at,
      }),
      rows.insert('mission_note_resume', {
        ...scope,
        ...inWorkspace,
        resumedAt: at,
      }),
    ];
  }

  private static reports(rows: SeededRows): string[] {
    const { workspaceId, tag } = rows;
    return [
      rows.insert('agent_report', {
        id: rows.id(43),
        reportedBy: rows.id(11),
        sessionId: `session-${tag}`,
        workspaceId: workspaceId,
        reporterName: 'CI',
        harness: 'claude',
        kind: 'problem',
        area: 'repo',
        summary: 'Slow install',
        details: 'The install takes ten minutes.',
        writtenAt: '2026-01-01T00:00:00Z',
      }),
    ];
  }

  private static sessions(rows: SeededRows): string[] {
    const { workspaceId, tag } = rows;
    const at = '2026-01-01T00:00:00Z';
    const reporter = { reportedBy: rows.id(11) };
    const session = { sessionId: `session-${tag}` };
    const inWorkspace = { workspaceId: workspaceId };
    return [
      rows.insert('agent_session', {
        ...reporter,
        ...session,
        ...inWorkspace,
        reporterName: 'CI',
        harness: 'claude',
        status: 'working',
        highestSeq: 1,
        reportedAt: at,
      }),
      rows.insert('agent_heartbeat', {
        ...reporter,
        ...session,
        ...inWorkspace,
        reporterName: 'CI',
        seq: 1,
        harness: 'claude',
        status: 'working',
        emittedAt: at,
      }),
      rows.insert('agent_session_usage', {
        ...reporter,
        ...session,
        ...inWorkspace,
        measure: 'cost',
        series: 'default',
        startTimeUnixNano: 1,
        timeUnixNano: 2,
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
    const bench = { serviceProfileId: rows.id(11) };
    return [
      rows.insert('artifact', {
        id: artifactId,
        ...bench,
        sessionId: `session-${tag}`,
        title: 'Page',
        kind: 'html',
        latestVersion: 1,
        workspaceId: workspaceId,
      }),
      rows.insert('artifact_version', {
        id: versionId,
        artifactId: artifactId,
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
        mediaType: 'text/html',
        objectKey: `object-${tag}`,
      }),
      rows.insert('artifact_render', {
        versionId: versionId,
        variantKey: 'a',
        width: 'wide',
      }),
      rows.insert('artifact_comment', {
        id: rows.id(52),
        artifactId: artifactId,
        version: 1,
        authorUserId: ownerId,
        body: 'Nice',
        number: 1,
      }),
      rows.insert('artifact_question', {
        artifactId: artifactId,
        questionId: rows.id(42),
      }),
    ];
  }

  /** The Needs you items of an artifact and of a question, neither read through a connection. */
  private static waiting(rows: SeededRows, artifactId: string): string[] {
    const { workspaceId, ownerId, tag } = rows;
    return [
      rows.insert('needs_you_item', {
        id: rows.id(53),
        workspaceId: workspaceId,
        kind: 'artifact_to_look_at',
        ownerUserId: ownerId,
        artifactId: artifactId,
      }),
      rows.insert('needs_you_item', {
        id: rows.id(54),
        workspaceId: workspaceId,
        kind: 'needs_input',
        reportedBy: rows.id(11),
        sessionId: `session-${tag}`,
      }),
    ];
  }
}

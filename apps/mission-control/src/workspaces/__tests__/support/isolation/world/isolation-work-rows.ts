import { readFileSync } from 'node:fs';
import { z } from 'zod';
import {
  cyId,
  type IsolationSide,
} from '#src/workspaces/__tests__/support/isolation/world/isolation-side.ts';

const at = '2026-01-01T00:00:00Z';
const fixtureSchema = z.looseObject({ payload: z.looseObject({}) });
const protocolFixtures = new URL(
  '../../../../../../../../packages/standards/fixtures/',
  import.meta.url,
);

/** One side's sessions, missions, artifacts, briefings and what waits on a person. */
export class IsolationWorkRows {
  static statements(side: IsolationSide): string[] {
    return [
      ...IsolationWorkRows.sessions(side),
      ...IsolationWorkRows.missions(side),
      ...IsolationWorkRows.artifacts(side),
      ...IsolationWorkRows.waiting(side),
      ...IsolationWorkRows.briefings(side),
    ];
  }

  private static sessions(side: IsolationSide): string[] {
    const { rows, marker, workspaceId } = side;
    const reporter = {
      reportedBy: side.id(11),
      sessionId: `session-${marker}`,
      workspaceId,
    };
    const now = new Date().toISOString();
    return [
      rows.insert('agent_session', {
        ...reporter,
        reporterName: `${marker} CI`,
        harness: 'claude-code',
        status: 'working',
        highestSeq: 1,
        reportedAt: now,
      }),
      rows.insert('agent_heartbeat', {
        ...reporter,
        reporterName: `${marker} CI`,
        seq: 1,
        harness: 'claude-code',
        status: 'working',
        summary: `${marker} Reading the registry.`,
        emittedAt: now,
      }),
    ];
  }

  private static missions(side: IsolationSide): string[] {
    const { rows, marker, workspaceId } = side;
    const scope = {
      scopeKind: 'epic',
      scopeId: '1',
      repository: `${marker}-org/store`,
    };
    const missionStatus = IsolationWorkRows.fixture(
      'mission.status.v1/valid/flight-rules-qualified.json',
    );
    const message = {
      ...missionStatus,
      payload: {
        ...missionStatus.payload,
        sessionId: `session-${marker}`,
        repository: `${marker}/store`,
        scope: { kind: 'epic', id: '1' },
      },
    };
    return [
      rows.insert('mission_status', {
        ...scope,
        reportedBy: side.id(11),
        sessionId: `session-${marker}`,
        workspaceId,
        harness: 'claude-code',
        message: JSON.stringify(message),
        emittedAt: new Date().toISOString(),
      }),
      rows.insert('mission_note', {
        ...scope,
        id: side.id(41),
        workspaceId,
        kind: 'decision',
        fields: JSON.stringify({
          question: `${marker} asked`,
          choice: `${marker} chose`,
          reason: `${marker} reason`,
        }),
        author: JSON.stringify({
          kind: 'agent',
          reporterName: `${marker} CI`,
          harness: 'claude-code',
          sessionId: `session-${marker}`,
          agentId: 'parent',
          agentType: 'main',
        }),
        writtenAt: at,
      }),
    ];
  }

  private static artifacts(side: IsolationSide): string[] {
    const { rows, marker, workspaceId, ownerId } = side;
    const bench = { serviceProfileId: side.id(11) };
    const sha256 = side.tag.repeat(64);
    return [
      rows.insert('artifact', {
        ...bench,
        id: side.id(50),
        sessionId: `session-${marker}`,
        title: `${marker} page`,
        kind: 'html',
        latestVersion: 1,
        workspaceId,
      }),
      rows.insert('artifact_version', {
        id: side.id(51),
        artifactId: side.id(50),
        version: 1,
        status: 'accepted',
        audience: 'owner',
        statusDeliveredAt: at,
        verdictDeliveredAt: at,
        widths: '{}',
        variants: JSON.stringify([
          { key: 'a', label: marker, mediaType: 'text/html', sha256, bytes: 1 },
        ]),
        title: `${marker} page`,
        kind: 'html',
      }),
      rows.insert('artifact_object', {
        ...bench,
        sha256,
        bytes: 1,
        mediaType: 'text/html',
        objectKey: `object-${marker}`,
      }),
      rows.insert('artifact_comment', {
        id: side.id(52),
        artifactId: side.id(50),
        version: 1,
        authorUserId: ownerId,
        body: `${marker} comment`,
        number: 1,
      }),
    ];
  }

  private static asked(side: IsolationSide) {
    const { marker } = side;
    const question = IsolationWorkRows.fixture(
      'agent.question.v1/valid/four-questions-multi-select.json',
    );
    return {
      ...question,
      id: side.id(42),
      payload: {
        ...question.payload,
        sessionId: `session-${marker}`,
        context: `${marker} context`,
        questions: [
          {
            question: `${marker} which?`,
            header: 'pick',
            multiSelect: false,
            options: [{ label: 'yes' }, { label: 'no' }],
          },
        ],
      },
    };
  }

  private static waiting(side: IsolationSide): string[] {
    const { rows, marker, workspaceId, ownerId } = side;
    const items = [
      { id: side.id(53), ownerUserId: ownerId },
      { id: side.id(55), ownerUserId: cyId },
    ];
    return [
      rows.insert('needs_you_item', {
        id: side.id(54),
        workspaceId,
        kind: 'needs_input',
        reportedBy: side.id(11),
        sessionId: `session-${marker}`,
      }),
      rows.insert('agent_question', {
        id: side.id(42),
        reportedBy: side.id(11),
        sessionId: `session-${marker}`,
        needsYouItemId: side.id(54),
        message: JSON.stringify(IsolationWorkRows.asked(side)),
      }),
      rows.insert('needs_you_item', {
        id: side.id(56),
        workspaceId,
        kind: 'artifact_to_look_at',
        ownerUserId: ownerId,
        artifactId: side.id(50),
      }),
      ...items.map((item, index) =>
        rows.insert('needs_you_item', {
          ...item,
          workspaceId,
          kind: 'major_break',
          connectionId: side.id(20),
          breakRepository: `${marker}/store`,
          breakWorkflow: `${marker} ci ${index}`,
          breakBranch: 'main',
          breakRunNumber: 1,
          breakRunUrl: `https://example.com/${marker}`,
          breakLastRunAt: at,
        }),
      ),
    ];
  }

  private static briefings(side: IsolationSide): string[] {
    const { rows, marker, workspaceId, ownerId } = side;
    const ran = new Date().toISOString();
    return [ownerId, cyId].map((userId, index) =>
      rows.insert('briefing', {
        id: side.id(45 + index),
        userId,
        workspaceId,
        trigger: 'manual',
        status: 'failed',
        startedAt: ran,
        finishedAt: ran,
        model: `${marker}-model`,
        inputTokens: 1,
        cachedInputTokens: 0,
        outputTokens: 1,
        reasoningTokens: 0,
        costMicroUsd: 0,
        prices: JSON.stringify({
          inputUsdPerMTok: 1,
          outputUsdPerMTok: 1,
          cachedInputUsdPerMTok: 1,
        }),
        error: `${marker} failed`,
        failureReason: 'provider',
      }),
    );
  }

  private static fixture(path: string) {
    return fixtureSchema.parse(
      JSON.parse(readFileSync(new URL(path, protocolFixtures), 'utf8')),
    );
  }
}
